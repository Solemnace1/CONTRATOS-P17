import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, HTTPException
from sqlalchemy import select

from app.analisis import proceso
from app.analisis.reglas_despacho import validar_verificacion
from app.auditoria import registrar
from app.db import SessionLocal
from app.deps import DB, Actual, ClienteInfo, obtener, verificar_version
from app.models import Contrato, EtapaProceso, Regla
from app.permisos import exigir
from app.schemas import ReglaCambio, ReglaEntrada, ReglaSalida

router = APIRouter(prefix="/reglas", tags=["reglas"])


async def reevaluar_despacho(despacho_id: uuid.UUID, regla_id: uuid.UUID | None = None) -> None:
    """Tras crear o cambiar una regla, se vuelve a revisar en todos los contratos analizados."""
    async with SessionLocal() as db:
        regla = await db.get(Regla, regla_id) if regla_id else None
        contratos = (await db.execute(select(Contrato).where(
            Contrato.despacho_id == despacho_id, Contrato.eliminado_en.is_(None), Contrato.etapa == EtapaProceso.listo
        ))).scalars().all()
        for c in contratos:
            await proceso.evaluar_reglas(db, c, solo=[regla] if regla and regla.activa else None)
        await db.commit()


def _validar(datos: ReglaEntrada) -> None:
    if err := validar_verificacion(datos.verificacion):
        raise HTTPException(422, {"codigo": "verificacion_invalida", "mensaje": err})


@router.get("", response_model=list[ReglaSalida])
async def listar(usuario: Actual, db: DB):
    exigir(usuario, "regla:ver")
    q = select(Regla).where(Regla.despacho_id == usuario.despacho_id, Regla.eliminado_en.is_(None)).order_by(Regla.creado_en)
    return (await db.execute(q)).scalars().all()


@router.post("", response_model=ReglaSalida, status_code=201)
async def crear(datos: ReglaEntrada, usuario: Actual, db: DB, cli: ClienteInfo, fondo: BackgroundTasks):
    exigir(usuario, "regla:administrar")
    _validar(datos)
    r = Regla(despacho_id=usuario.despacho_id, creado_por=usuario.id, **datos.model_dump())
    db.add(r)
    await db.flush()
    registrar(db, usuario, "crear", "regla", r.id, detalle={"nombre": r.nombre}, cliente=cli)
    await db.commit()
    fondo.add_task(reevaluar_despacho, usuario.despacho_id, r.id)
    return r


@router.put("/{regla_id}", response_model=ReglaSalida)
async def editar(regla_id: uuid.UUID, datos: ReglaCambio, usuario: Actual, db: DB, cli: ClienteInfo, fondo: BackgroundTasks):
    r = await obtener(db, Regla, regla_id, usuario)
    exigir(usuario, "regla:administrar", r)
    _validar(datos)
    verificar_version(r, datos.version)
    for k, v in datos.model_dump(exclude={"version"}).items():
        setattr(r, k, v)
    registrar(db, usuario, "editar", "regla", r.id, detalle={"nombre": r.nombre, "activa": r.activa}, cliente=cli)
    await db.commit()
    fondo.add_task(reevaluar_despacho, usuario.despacho_id, r.id)
    return r


@router.delete("/{regla_id}", status_code=204)
async def eliminar(regla_id: uuid.UUID, usuario: Actual, db: DB, cli: ClienteInfo):
    r = await obtener(db, Regla, regla_id, usuario)
    exigir(usuario, "regla:administrar", r)
    r.eliminado_en = datetime.now(UTC)
    registrar(db, usuario, "eliminar", "regla", r.id, detalle={"nombre": r.nombre}, cliente=cli)
    await db.commit()
