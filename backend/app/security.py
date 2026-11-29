"""Contraseñas, tokens y 2FA."""

import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
import pyotp

from app.config import get_settings

# Contraseñas más comunes filtradas: se rechazan aunque cumplan longitud.
_COMUNES = {
    "123456789012", "contraseña123", "contrasena123", "password1234", "qwertyuiop12",
    "abogado12345", "chihuahua123", "chihuahua2024", "chihuahua2025", "chihuahua2026",
    "123456123456", "111111111111", "000000000000", "iloveyou1234", "admin1234567",
    "mexico123456", "passwordpassword", "abcdefghijkl", "qwerty123456", "derecho12345",
}


def validar_contrasena(contrasena: str) -> str | None:
    """Devuelve un mensaje de error o None si la contraseña es aceptable."""
    if len(contrasena) < 12:
        return "La contraseña debe tener al menos 12 caracteres."
    if contrasena.lower() in _COMUNES or len(set(contrasena)) < 5:
        return "La contraseña es demasiado común. Elige otra."
    return None


def hashear(contrasena: str) -> str:
    return bcrypt.hashpw(contrasena.encode(), bcrypt.gensalt(rounds=12)).decode()


def verificar(contrasena: str, hash_: str) -> bool:
    try:
        return bcrypt.checkpw(contrasena.encode(), hash_.encode())
    except ValueError:
        return False


# Hash ficticio para igualar tiempos cuando el correo no existe (evita enumerar usuarios).
HASH_FICTICIO = hashear("no-existe-este-usuario-123")


def crear_access(usuario_id: uuid.UUID, despacho_id: uuid.UUID, rol: str, sesion_id: uuid.UUID) -> str:
    s = get_settings()
    ahora = datetime.now(UTC)
    datos = {
        "sub": str(usuario_id),
        "des": str(despacho_id),
        "rol": rol,
        "sid": str(sesion_id),
        "typ": "access",
        "iat": ahora,
        "exp": ahora + timedelta(minutes=s.access_minutos),
    }
    return jwt.encode(datos, s.jwt_secreto, algorithm="HS256")


def leer_token(token: str, tipo: str) -> dict:
    datos = jwt.decode(token, get_settings().jwt_secreto, algorithms=["HS256"])
    if datos.get("typ") != tipo:
        raise jwt.InvalidTokenError("tipo de token incorrecto")
    return datos


def nuevo_refresh() -> tuple[str, str]:
    """Refresh token opaco. Se guarda solo su hash SHA-256."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _huella(contrasena_hash: str) -> str:
    return hmac.new(get_settings().jwt_secreto.encode(), contrasena_hash.encode(), "sha256").hexdigest()[:16]


def crear_token_recuperacion(usuario_id: uuid.UUID, contrasena_hash: str) -> str:
    """Token de un solo uso: deja de servir en cuanto cambia la contraseña (huella)."""
    ahora = datetime.now(UTC)
    datos = {
        "sub": str(usuario_id),
        "typ": "recuperar",
        "hue": _huella(contrasena_hash),
        "exp": ahora + timedelta(minutes=30),
    }
    return jwt.encode(datos, get_settings().jwt_secreto, algorithm="HS256")


def huella_valida(datos: dict, contrasena_hash: str) -> bool:
    return hmac.compare_digest(datos.get("hue", ""), _huella(contrasena_hash))


def nuevo_totp() -> str:
    return pyotp.random_base32()


def uri_totp(secreto: str, correo: str) -> str:
    return pyotp.TOTP(secreto).provisioning_uri(name=correo, issuer_name="Expedientes P17")


def verificar_totp(secreto: str, codigo: str) -> bool:
    return pyotp.TOTP(secreto).verify(codigo.strip(), valid_window=1)
