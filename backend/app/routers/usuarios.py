import uuid

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from app.auditoria import registrar
from app.deps import DB, Actual, ClienteInfo, obtener
from app.models import Rol, Usuario
from app.permisos import exigir
from app.schemas import UsuarioCambio, UsuarioEntrada, UsuarioSalida
from app.security import hashear, validar_contrasena

router = APIRouter(prefix="/usuarios", tags=["usuarios"])


@router.get("", response_model=list[UsuarioSalida])
async def listar(usuario: Actual, db: DB):
    exigir(usuario, "usuario:administrar")
    q = select(Usuario).where(Usuario.despacho_id == usuario.despacho_id).order_by(Usuario.nombre_completo)
    return (await db.execute(q)).scalars().all()


@router.post("", response_model=UsuarioSalida, status_code=201)
async def crear(datos: UsuarioEntrada, usuario: Actual, db: DB, cli: ClienteInfo):
    exigir(usuario, "usuario:administrar")
    if err := validar_contrasena(datos.contrasena):
        raise HTTPException(422, {"codigo": "contrasena_debil", "mensaje": err})
    existe = await db.scalar(select(func.count()).where(func.lower(Usuario.correo) == datos.correo.lower()))
    if existe:
        raise HTTPException(409, {"codigo": "correo_duplicado", "mensaje": "Ya existe un usuario con ese correo."})
    nuevo = Usuario(
        despacho_id=usuario.despacho_id,
        nombre_completo=datos.nombre_completo,
        correo=datos.correo.lower(),
        contrasena_hash=hashear(datos.contrasena),
        rol=datos.rol,
    )
    db.add(nuevo)
    await db.flush()
    registrar(db, usuario, "crear", "usuario", nuevo.id, detalle={"rol": datos.rol, "correo": nuevo.correo},
              cliente=cli)
    await db.commit()
    return nuevo


@router.patch("/{usuario_id}", response_model=UsuarioSalida)
async def cambiar(usuario_id: uuid.UUID, datos: UsuarioCambio, usuario: Actual, db: DB, cli: ClienteInfo):
    exigir(usuario, "usuario:administrar")
    obj = await obtener(db, Usuario, usuario_id, usuario)
    if obj.id == usuario.id and (datos.activo is False or (datos.rol and datos.rol != Rol.abogado)):
        raise HTTPException(400, {"codigo": "operacion_invalida", "mensaje": "No puedes quitarte acceso a ti mismo."})
    cambios = datos.model_dump(exclude_none=True)
    for k, v in cambios.items():
        setattr(obj, k, v)
    registrar(db, usuario, "cambiar_permisos", "usuario", obj.id, detalle=cambios, cliente=cli)
    await db.commit()
    return obj
