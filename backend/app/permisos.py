"""Matriz de permisos de Contratos: única fuente de verdad sobre quién puede hacer qué."""

from typing import Any

from fastapi import HTTPException, status

from app.models import Rol, Usuario

A, S = Rol.abogado, Rol.asistente

MATRIZ: dict[str, set[Rol]] = {
    "contrato:ver": {A, S},
    "contrato:subir": {A, S},
    "contrato:editar": {A, S},
    "contrato:descargar": {A, S},
    "contrato:eliminar": {A},
    "clausula:revisar": {A, S},
    "clausula:comentar": {A, S},
    "regla:ver": {A, S},
    "regla:administrar": {A},
    "reporte:exportar": {A},
    "usuario:administrar": {A},
    "auditoria:ver": {A},
    "datos_cliente:administrar": {A},
}


def puede(usuario: Usuario, accion: str, recurso: Any = None) -> bool:
    if not usuario.activo or usuario.rol not in MATRIZ.get(accion, set()):
        return False
    return recurso is None or getattr(recurso, "despacho_id", usuario.despacho_id) == usuario.despacho_id


def exigir(usuario: Usuario, accion: str, recurso: Any = None) -> None:
    if not puede(usuario, accion, recurso):
        raise HTTPException(status.HTTP_403_FORBIDDEN, {"codigo": "sin_permiso", "mensaje": "No tienes permiso."})
