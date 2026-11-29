"""Almacenamiento de los PDF: cifrados en reposo (Fernet) y con nombre UUID.

En producción ALMACENAMIENTO_DIR debe apuntar a un volumen persistente."""

import hashlib
import re
from pathlib import Path

from app.config import get_settings
from app.models import fernet


def _raiz() -> Path:
    r = Path(get_settings().almacenamiento_dir).resolve()
    r.mkdir(parents=True, exist_ok=True)
    return r


def _ruta(clave: str) -> Path:
    ruta = (_raiz() / clave).resolve()
    if not ruta.is_relative_to(_raiz()):
        raise ValueError("Ruta inválida.")
    return ruta


def guardar(clave: str, datos: bytes) -> None:
    ruta = _ruta(clave)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_bytes(fernet().encrypt(datos))


def leer(clave: str) -> bytes:
    return fernet().decrypt(_ruta(clave).read_bytes())


def borrar(clave: str) -> None:
    _ruta(clave).unlink(missing_ok=True)


def sha256(datos: bytes) -> str:
    return hashlib.sha256(datos).hexdigest()


def nombre_seguro(nombre: str) -> str:
    base = Path(nombre.replace("\\", "/")).name
    return (re.sub(r"[\x00-\x1f\"]", "", base).strip() or "contrato.pdf")[:255]
