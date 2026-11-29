"""Quita datos personales antes de mandar texto a la IA o al índice de búsqueda.

La IA solo necesita el contenido jurídico de una cláusula: correos, teléfonos, RFC, CURP,
CLABE y números de cuenta se sustituyen por marcadores."""

import re

_PATRONES = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[correo]"),
    (re.compile(r"\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b"), "[RFC]"),
    (re.compile(r"\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b"), "[CURP]"),
    (re.compile(r"\b\d{18}\b"), "[CLABE]"),
    (re.compile(r"\b\d{10,16}\b"), "[cuenta]"),
    (re.compile(r"(?:\+?52[\s-]?)?(?:\(?\d{2,3}\)?[\s-]?)\d{3,4}[\s-]?\d{4}\b"), "[teléfono]"),
]


def redactar(texto: str) -> str:
    for patron, marcador in _PATRONES:
        texto = patron.sub(marcador, texto)
    return texto
