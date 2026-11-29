import uuid
from datetime import date, datetime
from enum import Enum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Auditoria, Usuario

# Campos que nunca se copian a la bitácora (datos personales o secretos).
_OCULTOS = {"contrasena_hash", "totp_secreto", "curp", "direccion"}


def _limpio(v: Any) -> Any:
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, datetime | date):
        return v.isoformat()
    if isinstance(v, Enum):
        return v.value
    return v


def instantanea(obj: Any, campos: list[str] | None = None) -> dict:
    cols = campos or [c.key for c in obj.__table__.columns]
    return {c: ("***" if c in _OCULTOS else _limpio(getattr(obj, c, None))) for c in cols}


def diferencias(antes: dict, despues: dict) -> dict:
    return {k: {"antes": antes.get(k), "despues": v} for k, v in despues.items() if antes.get(k) != v}


def registrar(
    db: AsyncSession,
    usuario: Usuario | None,
    accion: str,
    entidad: str,
    entidad_id: uuid.UUID | None = None,
    expediente_id: uuid.UUID | None = None,
    detalle: dict | None = None,
    cliente=None,
    despacho_id: uuid.UUID | None = None,
) -> None:
    db.add(
        Auditoria(
            despacho_id=despacho_id or (usuario.despacho_id if usuario else None),
            usuario_id=usuario.id if usuario else None,
            accion=accion,
            entidad=entidad,
            entidad_id=entidad_id,
            expediente_id=expediente_id,
            detalle={k: _limpio(v) for k, v in (detalle or {}).items()},
            ip=getattr(cliente, "ip", None),
            user_agent=getattr(cliente, "user_agent", None),
        )
    )
