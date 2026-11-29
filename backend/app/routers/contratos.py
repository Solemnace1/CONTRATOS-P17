import uuid
from datetime import UTC, datetime
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import case, func, select
from sqlalchemy.orm import selectinload

from app import archivos
from app.analisis import pdf, proceso
from app.auditoria import diferencias, instantanea, registrar
from app.config import get_settings
from app.deps import DB, Actual, ClienteInfo, obtener, verificar_version
from app.models import (
    Clausula,
    Comentario,
    Contrato,
    EstadoContrato,
    EstadoRevision,
    EtapaProceso,
    ResultadoRegla,
    TipoContrato,
)
from app.permisos import exigir
from app.reporte import generar_reporte
from app.schemas import (
    ClausulaCambio,
    ClausulaSalida,
    ComentarioEntrada,
    ComentarioSalida,
    ConteoRiesgos,
    ContratoCambio,
    ContratoDetalle,
    ContratoResumen,
    Pagina,
    ResultadoReglaSalida,
)

router = APIRouter(tags=["contratos"])


async def _estadisticas(db, ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    if not ids:
        return {}
    filas = await db.execute(
        select(
            Clausula.contrato_id,
            func.count(),
            func.sum(case((Clausula.riesgo == "alto", 1), else_=0)),
            func.sum(case((Clausula.riesgo == "medio", 1), else_=0)),
            func.sum(case((Clausula.riesgo == "bajo", 1), else_=0)),
            func.sum(case((Clausula.estado_revision == EstadoRevision.revisada, 1), else_=0)),
        )
        .where(Clausula.contrato_id.in_(ids))
        .group_by(Clausula.contrato_id)
    )
    return {
        cid: {"total_clausulas": t, "riesgos": ConteoRiesgos(alto=a or 0, medio=m or 0, bajo=b or 0), "revisadas": r or 0}
        for cid, t, a, m, b, r in filas
    }


async def resumenes(db, contratos: list[Contrato]) -> list[ContratoResumen]:
    est = await _estadisticas(db, [c.id for c in contratos])
    return [ContratoResumen.model_validate(c).model_copy(update=est.get(c.id, {})) for c in contratos]


@router.get("/contratos", response_model=Pagina[ContratoResumen])
async def listar(
    usuario: Actual,
    db: DB,
    estado: EstadoContrato | None = None,
    tipo: TipoContrato | None = None,
    cliente: str | None = Query(None, max_length=200),
    buscar: str | None = Query(None, max_length=100),
    pagina: int = Query(1, ge=1),
    limite: int = Query(20, ge=1, le=100),
):
    exigir(usuario, "contrato:ver")
    q = select(Contrato).where(Contrato.despacho_id == usuario.despacho_id, Contrato.eliminado_en.is_(None))
    if estado:
        q = q.where(Contrato.estado == estado)
    if tipo:
        q = q.where(Contrato.tipo == tipo)
    if cliente:
        q = q.where(func.lower(Contrato.cliente) == cliente.lower())
    if buscar:
        patron = f"%{buscar}%"
        q = q.where(
            func.f_unaccent(Contrato.cliente).ilike(func.f_unaccent(patron))
            | func.f_unaccent(func.coalesce(Contrato.contraparte, "")).ilike(func.f_unaccent(patron))
            | func.f_unaccent(Contrato.nombre_archivo).ilike(func.f_unaccent(patron))
        )
    total = await db.scalar(select(func.count()).select_from(q.subquery()))
    filas = (await db.execute(q.order_by(Contrato.creado_en.desc()).offset((pagina - 1) * limite).limit(limite))).scalars().all()
    return Pagina(elementos=await resumenes(db, list(filas)), total=total or 0, pagina=pagina, limite=limite)


@router.post("/contratos", response_model=ContratoResumen, status_code=201)
async def subir(
    usuario: Actual,
    db: DB,
    cli: ClienteInfo,
    fondo: BackgroundTasks,
    archivo: UploadFile = File(...),
    cliente: str = Form(..., min_length=1, max_length=200),
    contraparte: str | None = Form(None, max_length=200),
    tipo: TipoContrato = Form(TipoContrato.otro),
):
    exigir(usuario, "contrato:subir")
    limite = get_settings().max_archivo_mb * 1024 * 1024
    datos = await archivo.read(limite + 1)
    nombre = archivos.nombre_seguro(archivo.filename or "contrato.pdf")
    try:
        pdf.validar(nombre, datos)
    except pdf.PdfInvalido as e:
        raise HTTPException(413 if len(datos) > limite else 422, {"codigo": "archivo_invalido", "mensaje": str(e)}) from None
    cid = uuid.uuid4()
    clave = f"{usuario.despacho_id}/{cid}.pdf.enc"
    archivos.guardar(clave, datos)
    c = Contrato(
        id=cid, despacho_id=usuario.despacho_id, nombre_archivo=nombre, clave_archivo=clave, sha256=archivos.sha256(datos),
        tamano_bytes=len(datos), cliente=cliente.strip(), contraparte=(contraparte or "").strip() or None, tipo=tipo,
        subido_por=usuario.id,
    )
    db.add(c)
    registrar(db, usuario, "subir", "contrato", c.id, c.id, {"nombre": nombre, "tamano": len(datos), "cliente": c.cliente}, cli)
    await db.commit()
    fondo.add_task(proceso.procesar, c.id)
    return (await resumenes(db, [c]))[0]


async def _detalle(db, c: Contrato) -> ContratoDetalle:
    clausulas = list((await db.execute(
        select(Clausula).where(Clausula.contrato_id == c.id).options(selectinload(Clausula.comentarios)).order_by(Clausula.numero)
    )).scalars())
    reglas = list((await db.execute(select(ResultadoRegla).where(ResultadoRegla.contrato_id == c.id))).scalars())
    orden = {"falla": 0, "cumple": 1, "no_aplica": 2}
    reglas.sort(key=lambda r: (orden[r.resultado.value], r.regla.nombre))
    revisadas = sum(1 for x in clausulas if x.estado_revision == EstadoRevision.revisada)
    base = (await resumenes(db, [c]))[0]
    return ContratoDetalle(
        **base.model_dump(),
        usado_ocr=c.usado_ocr,
        analizado_con=c.analizado_con,
        clausulas=[ClausulaSalida.model_validate(x) for x in clausulas],
        reglas=[
            ResultadoReglaSalida(id=r.id, regla_id=r.regla_id, nombre=r.regla.nombre, descripcion=r.regla.descripcion,
                                 resultado=r.resultado, evidencia=r.evidencia, clausula_id=r.clausula_id)
            for r in reglas if r.regla.eliminado_en is None and r.regla.activa
        ],
        progreso_revision=round(100 * revisadas / len(clausulas)) if clausulas else 0,
    )


@router.get("/contratos/{contrato_id}", response_model=ContratoDetalle)
async def ver(contrato_id: uuid.UUID, usuario: Actual, db: DB, cli: ClienteInfo):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:ver", c)
    registrar(db, usuario, "ver", "contrato", c.id, c.id, cliente=cli)
    await db.commit()
    return await _detalle(db, c)


@router.get("/contratos/{contrato_id}/estado", response_model=ContratoResumen)
async def estado_proceso(contrato_id: uuid.UUID, usuario: Actual, db: DB):
    """Consulta ligera para la barra de progreso (sin auditoría ni cláusulas)."""
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:ver", c)
    return (await resumenes(db, [c]))[0]


@router.put("/contratos/{contrato_id}", response_model=ContratoResumen)
async def editar(contrato_id: uuid.UUID, datos: ContratoCambio, usuario: Actual, db: DB, cli: ClienteInfo, fondo: BackgroundTasks):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:editar", c)
    antes = instantanea(c, ["cliente", "contraparte", "tipo", "fecha_firma", "fecha_vencimiento", "estado"])
    verificar_version(c, datos.version)
    cambios = datos.model_dump(exclude={"version"}, exclude_unset=True)
    for k, v in cambios.items():
        setattr(c, k, v)
    registrar(db, usuario, "editar", "contrato", c.id, c.id, diferencias(antes, instantanea(c, list(antes))), cli)
    await db.commit()
    if "tipo" in cambios and c.etapa == EtapaProceso.listo:
        # Algunas reglas dependen del tipo de contrato.
        await proceso.evaluar_reglas(db, c)
        await db.commit()
    await db.refresh(c)
    return (await resumenes(db, [c]))[0]


@router.post("/contratos/{contrato_id}/reintentar", response_model=ContratoResumen)
async def reintentar(contrato_id: uuid.UUID, usuario: Actual, db: DB, fondo: BackgroundTasks):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:subir", c)
    if c.etapa not in (EtapaProceso.error, EtapaProceso.listo):
        raise HTTPException(409, {"codigo": "en_proceso", "mensaje": "El contrato todavía se está analizando."})
    c.etapa, c.progreso, c.error = EtapaProceso.en_cola, 0, None
    await db.commit()
    fondo.add_task(proceso.procesar, c.id)
    return (await resumenes(db, [c]))[0]


@router.delete("/contratos/{contrato_id}", status_code=204)
async def eliminar(contrato_id: uuid.UUID, usuario: Actual, db: DB, cli: ClienteInfo):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:eliminar", c)
    c.eliminado_en = datetime.now(UTC)
    registrar(db, usuario, "eliminar", "contrato", c.id, c.id, {"nombre": c.nombre_archivo}, cli)
    await db.commit()


@router.get("/contratos/{contrato_id}/original")
async def descargar_original(contrato_id: uuid.UUID, usuario: Actual, db: DB, cli: ClienteInfo):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:descargar", c)
    datos = archivos.leer(c.clave_archivo)
    registrar(db, usuario, "descargar", "contrato", c.id, c.id, {"nombre": c.nombre_archivo}, cli)
    await db.commit()
    return Response(datos, media_type="application/pdf", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(c.nombre_archivo)}", "Cache-Control": "no-store"})


@router.get("/contratos/{contrato_id}/reporte.pdf")
async def reporte(contrato_id: uuid.UUID, usuario: Actual, db: DB, cli: ClienteInfo):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "reporte:exportar", c)
    if c.etapa != EtapaProceso.listo:
        raise HTTPException(409, {"codigo": "en_proceso", "mensaje": "El contrato todavía se está analizando."})
    detalle = await _detalle(db, c)
    datos = generar_reporte(detalle, usuario.despacho.nombre)
    registrar(db, usuario, "exportar", "reporte", c.id, c.id, {"formato": "pdf"}, cli)
    await db.commit()
    nombre = f"Revision - {c.cliente} - {c.nombre_archivo.removesuffix('.pdf')}.pdf"
    return Response(datos, media_type="application/pdf", headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(nombre)}", "Cache-Control": "no-store"})


# ---------------------------------------------------------------- cláusulas


@router.get("/contratos/{contrato_id}/clausulas", response_model=list[ClausulaSalida])
async def clausulas(contrato_id: uuid.UUID, usuario: Actual, db: DB):
    c = await obtener(db, Contrato, contrato_id, usuario)
    exigir(usuario, "contrato:ver", c)
    return (await _detalle(db, c)).clausulas


async def _clausula(db, clausula_id: uuid.UUID, usuario) -> tuple[Clausula, Contrato]:
    x = await db.get(Clausula, clausula_id)
    if x is None:
        raise HTTPException(404, {"codigo": "no_encontrado", "mensaje": "No encontrado."})
    c = await obtener(db, Contrato, x.contrato_id, usuario)
    return x, c


@router.put("/clausulas/{clausula_id}", response_model=ClausulaSalida)
async def revisar(clausula_id: uuid.UUID, datos: ClausulaCambio, usuario: Actual, db: DB, cli: ClienteInfo):
    x, c = await _clausula(db, clausula_id, usuario)
    exigir(usuario, "clausula:revisar", c)
    verificar_version(x, datos.version)
    antes = x.estado_revision.value
    x.estado_revision = datos.estado_revision
    x.revisada_por = usuario.id if datos.estado_revision != EstadoRevision.pendiente else None
    x.revisada_en = datetime.now(UTC) if datos.estado_revision != EstadoRevision.pendiente else None
    registrar(db, usuario, "revisar", "clausula", x.id, c.id, {"de": antes, "a": datos.estado_revision.value, "numero": x.numero}, cli)
    await db.flush()
    # El estado del contrato avanza solo: en revisión al primer cambio, revisado al completar.
    estados = list((await db.execute(select(Clausula.estado_revision).where(Clausula.contrato_id == c.id))).scalars())
    if c.estado != EstadoContrato.firmado:
        if all(e == EstadoRevision.revisada for e in estados):
            c.estado = EstadoContrato.revisado
        elif any(e != EstadoRevision.pendiente for e in estados):
            c.estado = EstadoContrato.en_revision
        else:
            c.estado = EstadoContrato.pendiente
    await db.commit()
    await db.refresh(x, ["comentarios"])
    return x


@router.post("/clausulas/{clausula_id}/comentarios", response_model=ComentarioSalida, status_code=201)
async def comentar(clausula_id: uuid.UUID, datos: ComentarioEntrada, usuario: Actual, db: DB, cli: ClienteInfo):
    x, c = await _clausula(db, clausula_id, usuario)
    exigir(usuario, "clausula:comentar", c)
    com = Comentario(clausula_id=x.id, autor_id=usuario.id, contenido=datos.contenido.strip())
    db.add(com)
    await db.flush()
    registrar(db, usuario, "comentar", "clausula", x.id, c.id, {"numero": x.numero}, cli)
    await db.commit()
    await db.refresh(com, ["autor"])
    return com
