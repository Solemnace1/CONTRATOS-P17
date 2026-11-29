"""Procesamiento de un contrato subido, por etapas, con progreso visible en la interfaz:

    en_cola → leyendo (PyMuPDF; OCR si hace falta) → extrayendo (cláusulas y datos del
    contrato) → analizando (IA o reglas) → reglas (reglas del despacho) → listo

Corre en segundo plano después de la subida. Si el servidor se reinicia a la mitad, al
arrancar se retoman los contratos que quedaron sin terminar.
"""

import asyncio
import calendar
import logging
import uuid
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import archivos
from app.analisis import ia, pdf, reglas_despacho, reglas_texto
from app.analisis.embeddings import vectorizar
from app.analisis.privacidad import redactar
from app.auditoria import registrar
from app.config import get_settings
from app.db import SessionLocal
from app.models import (
    Clausula,
    Contrato,
    EtapaProceso,
    Regla,
    ResultadoRegla,
    TipoContrato,
)

log = logging.getLogger("contratos.proceso")

AVANCE = {
    EtapaProceso.en_cola: 0, EtapaProceso.leyendo: 10, EtapaProceso.ocr: 25, EtapaProceso.extrayendo: 45,
    EtapaProceso.analizando: 65, EtapaProceso.reglas: 85, EtapaProceso.listo: 100,
}
PENDIENTES = (EtapaProceso.en_cola, EtapaProceso.leyendo, EtapaProceso.ocr, EtapaProceso.extrayendo,
              EtapaProceso.analizando, EtapaProceso.reglas)


def sumar_meses(d: date, meses: int) -> date:
    m = d.month - 1 + meses
    anio, mes = d.year + m // 12, m % 12 + 1
    return date(anio, mes, min(d.day, calendar.monthrange(anio, mes)[1]))


async def _etapa(db: AsyncSession, c: Contrato, etapa: EtapaProceso) -> None:
    c.etapa, c.progreso = etapa, AVANCE[etapa]
    await db.commit()


async def procesar(contrato_id: uuid.UUID) -> None:
    async with SessionLocal() as db:
        c = await db.get(Contrato, contrato_id)
        if c is None or c.eliminado_en is not None:
            return
        try:
            await _procesar(db, c)
        except Exception as e:  # noqa: BLE001 — se reporta en la interfaz y se puede reintentar
            log.exception("Fallo al procesar el contrato %s", contrato_id)
            await db.rollback()
            c = await db.get(Contrato, contrato_id)
            c.etapa, c.error = EtapaProceso.error, str(e)[:500] or "Error al procesar el contrato."
            await db.commit()


async def _procesar(db: AsyncSession, c: Contrato) -> None:
    s = get_settings()
    c.error = None
    await _etapa(db, c, EtapaProceso.leyendo)
    datos = archivos.leer(c.clave_archivo)
    paginas, uso_ocr = await asyncio.to_thread(pdf.extraer_texto, datos)
    if uso_ocr:
        await _etapa(db, c, EtapaProceso.ocr)
    texto = "\n".join(paginas)
    if len(texto.strip()) < 50:
        raise ValueError("No se pudo leer texto del PDF, ni con OCR. Verifica que el documento sea legible.")
    c.paginas, c.usado_ocr, c.texto = len(paginas), uso_ocr, texto

    await _etapa(db, c, EtapaProceso.extrayendo)
    md = reglas_texto.metadatos(texto)
    if c.tipo == TipoContrato.otro and md.tipo != "otro":
        c.tipo = TipoContrato(md.tipo)
    if not c.contraparte and len(md.partes) == 2:
        c.contraparte = next((p for p in md.partes if p.lower() not in c.cliente.lower()), md.partes[1]).title()
    c.fecha_firma = c.fecha_firma or md.fecha_firma
    if not c.fecha_vencimiento and c.fecha_firma and md.meses_vigencia:
        c.fecha_vencimiento = sumar_meses(c.fecha_firma, md.meses_vigencia)
    crudas = reglas_texto.segmentar(texto)
    if not crudas:
        raise ValueError("No se encontraron cláusulas en el documento.")

    await _etapa(db, c, EtapaProceso.analizando)
    de_ia: dict[int, dict] = {}
    c.analizado_con = "reglas"
    if s.ia_proveedor == "claude":
        try:
            de_ia = await ia.analizar_clausulas(crudas, c.tipo.value)
            c.analizado_con = s.ia_modelo if len(de_ia) == len(crudas) else f"{s.ia_modelo} + reglas"
        except ia.ErrorIA as e:
            log.warning("IA no disponible, se usa el analizador por reglas: %s", e)
            c.analizado_con = "reglas (respaldo)"
    await db.execute(delete(Clausula).where(Clausula.contrato_id == c.id))
    vectores = await vectorizar([f"{x.titulo}. {redactar(x.texto)}" for x in crudas])
    for x, vec in zip(crudas, vectores, strict=True):
        tipo = reglas_texto.clasificar(x.titulo, x.texto)
        riesgo, exp, cita = reglas_texto.evaluar_riesgo(tipo, x.texto, c.tipo.value)
        resumen = reglas_texto.resumir(tipo, x.texto)
        if (r := de_ia.get(x.numero)) is not None:
            tipo, riesgo, resumen = r["tipo"], r["riesgo"], r["resumen"]
            exp = r.get("explicacion_riesgo") if riesgo != "ninguno" else None
            cita = r.get("cita") or (cita if riesgo != "ninguno" else None)
        db.add(Clausula(
            contrato_id=c.id, numero=x.numero, titulo=x.titulo[:300], texto_original=x.texto, resumen=resumen,
            tipo=tipo, riesgo=riesgo, explicacion_riesgo=exp, cita_riesgo=cita,
            texto_busqueda=reglas_texto.normalizar(f"{x.titulo} {redactar(x.texto)}"), embedding=vec,
        ))
    await db.flush()

    await _etapa(db, c, EtapaProceso.reglas)
    await evaluar_reglas(db, c)
    await _etapa(db, c, EtapaProceso.listo)
    registrar(db, None, "analizar", "contrato", c.id, c.id, {"con": c.analizado_con, "clausulas": len(crudas), "ocr": uso_ocr},
              despacho_id=c.despacho_id)
    await db.commit()


async def evaluar_reglas(db: AsyncSession, c: Contrato, solo: list[Regla] | None = None) -> None:
    """(Re)evalúa las reglas activas del despacho contra el contrato."""
    reglas = solo if solo is not None else list((await db.execute(
        select(Regla).where(Regla.despacho_id == c.despacho_id, Regla.activa.is_(True), Regla.eliminado_en.is_(None))
    )).scalars())
    clausulas = list((await db.execute(select(Clausula).where(Clausula.contrato_id == c.id).order_by(Clausula.numero))).scalars())
    vistas = [reglas_despacho.ClausulaVista(x.numero, x.tipo.value, x.texto_original, x.titulo) for x in clausulas]
    por_numero = {x.numero: x.id for x in clausulas}
    libres = [r for r in reglas if not r.verificacion]
    de_ia: dict[str, dict] = {}
    if libres and get_settings().ia_proveedor == "claude":
        try:
            crudas = [reglas_texto.ClausulaCruda(x.numero, x.titulo, x.texto_original) for x in clausulas]
            de_ia = await ia.evaluar_reglas([(str(r.id), r.nombre, r.descripcion) for r in libres], crudas)
        except ia.ErrorIA as e:
            log.warning("IA no disponible para reglas: %s", e)
    for r in reglas:
        if r.verificacion:
            ev = reglas_despacho.evaluar(r.verificacion, vistas, c.tipo.value)
            res, evid, num = ev.resultado, ev.evidencia, ev.clausula_numero
        elif (x := de_ia.get(str(r.id))) is not None:
            res, evid, num = x["resultado"], x["evidencia"], x.get("clausula_numero")
        else:
            res, evid, num = "no_aplica", "Regla en lenguaje natural: revisa el contrato manualmente o activa la IA.", None
        existente = (await db.execute(
            select(ResultadoRegla).where(ResultadoRegla.contrato_id == c.id, ResultadoRegla.regla_id == r.id)
        )).scalar_one_or_none()
        if existente is None:
            existente = ResultadoRegla(contrato_id=c.id, regla_id=r.id)
            db.add(existente)
        existente.resultado, existente.evidencia, existente.clausula_id = res, evid, por_numero.get(num) if num else None


async def retomar_pendientes() -> None:
    """Al arrancar: vuelve a encolar los contratos que quedaron a medio procesar."""
    async with SessionLocal() as db:
        ids = list((await db.execute(
            select(Contrato.id).where(Contrato.etapa.in_(PENDIENTES), Contrato.eliminado_en.is_(None))
        )).scalars())
    for i in ids:
        asyncio.create_task(procesar(i))

