import uuid
from dataclasses import dataclass
from typing import Annotated, TypeVar

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import Sesion, Usuario
from app.security import leer_token

bearer = HTTPBearer(auto_error=False)
DB = Annotated[AsyncSession, Depends(get_db)]


def _no_autorizado(mensaje: str = "Sesión inválida o expirada.") -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, {"codigo": "no_autenticado", "mensaje": mensaje})


async def usuario_actual(
    db: DB, cred: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> Usuario:
    if cred is None:
        raise _no_autorizado()
    try:
        datos = leer_token(cred.credentials, "access")
    except jwt.PyJWTError:
        raise _no_autorizado() from None
    usuario = await db.get(Usuario, uuid.UUID(datos["sub"]))
    if usuario is None or not usuario.activo:
        raise _no_autorizado()
    # Un logout revoca la sesión: el access token muere con ella aunque no haya expirado.
    sesion = await db.get(Sesion, uuid.UUID(datos["sid"]))
    if sesion is None or sesion.revocada_en is not None:
        raise _no_autorizado()
    usuario.sesion_id = sesion.id  # type: ignore[attr-defined]
    return usuario


Actual = Annotated[Usuario, Depends(usuario_actual)]


@dataclass
class Cliente:
    ip: str | None
    user_agent: str | None


def cliente(request: Request) -> Cliente:
    # Detrás del proxy de Railway la IP real viene en X-Forwarded-For.
    xff = request.headers.get("x-forwarded-for")
    ip = xff.split(",")[0].strip() if xff else (request.client.host if request.client else None)
    return Cliente(ip=ip, user_agent=(request.headers.get("user-agent") or "")[:300])


ClienteInfo = Annotated[Cliente, Depends(cliente)]

T = TypeVar("T")


async def obtener(db: AsyncSession, modelo: type[T], id_: uuid.UUID, usuario: Usuario) -> T:
    """Busca un registro del despacho del usuario. Un ID ajeno responde 404 (no 403) para no
    revelar que existe."""
    q = select(modelo).where(modelo.id == id_, modelo.despacho_id == usuario.despacho_id)  # type: ignore[attr-defined]
    if hasattr(modelo, "eliminado_en"):
        q = q.where(modelo.eliminado_en.is_(None))  # type: ignore[attr-defined]
    obj = (await db.execute(q)).unique().scalar_one_or_none()
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, {"codigo": "no_encontrado", "mensaje": "No encontrado."})
    return obj


def verificar_version(obj, version: int) -> None:
    if obj.version != version:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            {
                "codigo": "conflicto_version",
                "mensaje": "Alguien más modificó este registro. Recarga para ver los cambios.",
                "detalle": {"version_actual": obj.version},
            },
        )
    obj.version += 1
