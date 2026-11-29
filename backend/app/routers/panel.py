"""Búsqueda, dashboard, auditoría y derechos de los titulares de datos (LFPDPPP)."""

import io
import json
import re
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import delete, func, select

from app import archivos
from app.analisis.embeddings import vectorizar
from app.analisis.reglas_texto import normalizar
from app.auditoria import registrar
from app.deps import DB, Actual, ClienteInfo
from app.models import (
    Auditoria,
    Clausula,
    Contrato,
    EstadoContrato,
    EstadoRevision,
    EtapaProceso,
    Riesgo,
    Usuario,
)
from app.permisos import exigir
from app.schemas import ActividadSalida, AuditoriaSalida, Pagina, ResultadoBusqueda, Resumen

router = APIRouter(tags=["panel"])


def _fragmento(texto: str, consulta: str, ancho: int = 110) -> str:
    """Contexto alrededor de la coincidencia (o el inicio de la cláusula)."""
    n = normalizar(texto)
    i = n.find(normalizar(consulta)) if consulta else -1
    if i < 0:
        palabras = [w for w in normalizar(consulta).split() if len(w) > 3]
        i = next((n.find(w) for w in palabras if n.find(w) >= 0), 0)
    ini, fin = max(0, i - ancho), min(len(texto), i + len(consulta) + ancho)
    return ("…" if ini else "") + re.sub(r"\s+", " ", texto[ini:fin]).strip() + ("…" if fin < len(texto) else "")


@router.get("/buscar", response_model=list[ResultadoBusqueda])
async def buscar(usuario: Actual, db: DB, q: str = Query(..., min_length=2, max_length=200), limite: int = Query(20, ge=1, le=50)):
    """Búsqueda híbrida: coincidencia literal (sin acentos) primero, después similitud semántica."""
    exigir(usuario, "contrato:ver")
    base = (
        select(Clausula, Contrato)
        .join(Contrato, Contrato.id == Clausula.contrato_id)
        .where(Contrato.despacho_id == usuario.despacho_id, Contrato.eliminado_en.is_(None))
    )
    literal = (await db.execute(base.where(Clausula.texto_busqueda.contains(normalizar(q))).limit(limite))).all()
    vec = (await vectorizar([q], tipo="query"))[0]
    distancia = Clausula.embedding.cosine_distance(vec)
    semantica = (await db.execute(
        base.add_columns(distancia.label("d")).where(Clausula.embedding.is_not(None)).order_by(distancia).limit(limite)
    )).all()
    vistos: dict[uuid.UUID, ResultadoBusqueda] = {}
    for x, c in literal:
        vistos[x.id] = ResultadoBusqueda(contrato_id=c.id, contrato=c.nombre_archivo, cliente=c.cliente, clausula_id=x.id,
                                         clausula_numero=x.numero, clausula_titulo=x.titulo,
                                         fragmento=_fragmento(x.texto_original, q), puntaje=1.0)
    for x, c, d in semantica:
        similitud = 1 - float(d)
        if x.id in vistos or similitud < 0.12:
            continue
        vistos[x.id] = ResultadoBusqueda(contrato_id=c.id, contrato=c.nombre_archivo, cliente=c.cliente, clausula_id=x.id,
                                         clausula_numero=x.numero, clausula_titulo=x.titulo,
                                         fragmento=_fragmento(x.texto_original, q), puntaje=round(similitud, 3))
    return sorted(vistos.values(), key=lambda r: r.puntaje, reverse=True)[:limite]


@router.get("/dashboard/resumen", response_model=Resumen)
async def resumen(usuario: Actual, db: DB):
    exigir(usuario, "contrato:ver")
    d = usuario.despacho_id
    ahora = datetime.now(UTC)
    vivo = (Contrato.despacho_id == d, Contrato.eliminado_en.is_(None))

    async def n(q):
        return await db.scalar(q) or 0

    return Resumen(
        contratos_pendientes=await n(select(func.count()).select_from(Contrato).where(
            *vivo, Contrato.estado.in_([EstadoContrato.pendiente, EstadoContrato.en_revision]), Contrato.etapa == EtapaProceso.listo)),
        en_proceso=await n(select(func.count()).select_from(Contrato).where(*vivo, Contrato.etapa.not_in([EtapaProceso.listo, EtapaProceso.error]))),
        riesgos_altos_semana=await n(select(func.count()).select_from(Clausula).join(Contrato).where(
            *vivo, Clausula.riesgo == Riesgo.alto, Contrato.creado_en >= ahora - timedelta(days=7))),
        revisados_mes=await n(select(func.count()).select_from(Contrato).where(
            *vivo, Contrato.estado.in_([EstadoContrato.revisado, EstadoContrato.firmado]),
            Contrato.actualizado_en >= ahora.replace(day=1, hour=0, minute=0, second=0, microsecond=0))),
        clausulas_por_revisar=await n(select(func.count()).select_from(Clausula).join(Contrato).where(
            *vivo, Clausula.estado_revision != EstadoRevision.revisada, Clausula.riesgo.in_([Riesgo.alto, Riesgo.medio]))),
    )


@router.get("/dashboard/actividad", response_model=list[ActividadSalida])
async def actividad(usuario: Actual, db: DB, limite: int = Query(12, ge=1, le=50)):
    exigir(usuario, "contrato:ver")
    filas = await db.execute(
        select(Auditoria, Contrato.nombre_archivo, Usuario.nombre_completo)
        .outerjoin(Contrato, Contrato.id == Auditoria.expediente_id)
        .outerjoin(Usuario, Usuario.id == Auditoria.usuario_id)
        .where(Auditoria.despacho_id == usuario.despacho_id, Auditoria.accion.in_(["subir", "analizar", "revisar", "comentar", "exportar"]))
        .order_by(Auditoria.creado_en.desc()).limit(limite)
    )
    return [ActividadSalida(fecha=a.creado_en, accion=a.accion, entidad=a.entidad, contrato_id=a.expediente_id, contrato=nombre,
                            usuario=autor) for a, nombre, autor in filas]


@router.get("/auditoria", response_model=Pagina[AuditoriaSalida])
async def auditoria(usuario: Actual, db: DB, accion: str | None = None, usuario_id: uuid.UUID | None = None,
                    pagina: int = Query(1, ge=1), limite: int = Query(50, ge=1, le=100)):
    exigir(usuario, "auditoria:ver")
    q = select(Auditoria).where(Auditoria.despacho_id == usuario.despacho_id)
    if accion:
        q = q.where(Auditoria.accion == accion)
    if usuario_id:
        q = q.where(Auditoria.usuario_id == usuario_id)
    total = await db.scalar(select(func.count()).select_from(q.subquery()))
    filas = (await db.execute(q.order_by(Auditoria.creado_en.desc()).offset((pagina - 1) * limite).limit(limite))).scalars().all()
    return Pagina(elementos=filas, total=total or 0, pagina=pagina, limite=limite)


# ---------------------------------------------------------------- LFPDPPP: derechos ARCO del cliente


@router.get("/clientes")
async def clientes(usuario: Actual, db: DB):
    exigir(usuario, "contrato:ver")
    filas = await db.execute(
        select(Contrato.cliente, func.count()).where(Contrato.despacho_id == usuario.despacho_id, Contrato.eliminado_en.is_(None))
        .group_by(Contrato.cliente).order_by(Contrato.cliente)
    )
    return [{"cliente": c, "contratos": n} for c, n in filas]


async def _contratos_de(db, usuario, cliente: str) -> list[Contrato]:
    filas = (await db.execute(select(Contrato).where(
        Contrato.despacho_id == usuario.despacho_id, func.lower(Contrato.cliente) == cliente.lower()
    ))).scalars().all()
    if not filas:
        raise HTTPException(404, {"codigo": "no_encontrado", "mensaje": "No hay contratos de ese cliente."})
    return list(filas)


@router.get("/clientes/{cliente}/exportar")
async def exportar_cliente(cliente: str, usuario: Actual, db: DB, cli: ClienteInfo):
    """Acceso/portabilidad: todo lo que el despacho guarda de un cliente, en un ZIP."""
    exigir(usuario, "datos_cliente:administrar")
    contratos = await _contratos_de(db, usuario, cliente)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for c in contratos:
            clausulas = (await db.execute(select(Clausula).where(Clausula.contrato_id == c.id).order_by(Clausula.numero))).scalars().all()
            z.writestr(f"{c.id}/datos.json", json.dumps({
                "contrato": c.nombre_archivo, "cliente": c.cliente, "contraparte": c.contraparte, "tipo": c.tipo.value,
                "fecha_firma": str(c.fecha_firma or ""), "estado": c.estado.value, "eliminado": c.eliminado_en is not None,
                "clausulas": [{"numero": x.numero, "titulo": x.titulo, "texto": x.texto_original, "resumen": x.resumen,
                               "riesgo": x.riesgo.value, "comentarios": [k.contenido for k in x.comentarios]} for x in clausulas],
            }, ensure_ascii=False, indent=2))
            try:
                z.writestr(f"{c.id}/{c.nombre_archivo}", archivos.leer(c.clave_archivo))
            except FileNotFoundError:
                pass
    registrar(db, usuario, "exportar", "cliente", detalle={"cliente": cliente, "contratos": len(contratos)}, cliente=cli)
    await db.commit()
    return Response(buf.getvalue(), media_type="application/zip", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote('datos-' + cliente)}.zip", "Cache-Control": "no-store"})


@router.delete("/clientes/{cliente}", status_code=204)
async def eliminar_cliente(cliente: str, usuario: Actual, db: DB, cli: ClienteInfo, confirmacion: str = Query(...)):
    """Cancelación: borra de forma definitiva contratos, archivos, cláusulas y comentarios de un
    cliente. Pide escribir el nombre del cliente como confirmación. La bitácora conserva solo
    el hecho del borrado."""
    exigir(usuario, "datos_cliente:administrar")
    if confirmacion.strip().lower() != cliente.strip().lower():
        raise HTTPException(422, {"codigo": "confirmacion", "mensaje": "Escribe el nombre exacto del cliente para confirmar."})
    contratos = await _contratos_de(db, usuario, cliente)
    for c in contratos:
        archivos.borrar(c.clave_archivo)
    await db.execute(delete(Contrato).where(Contrato.id.in_([c.id for c in contratos])))
    registrar(db, usuario, "eliminar", "cliente", detalle={"contratos": len(contratos), "definitivo": True}, cliente=cli)
    await db.commit()
