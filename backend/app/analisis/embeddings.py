"""Vectores para búsqueda semántica.

- "local": hashing de palabras y pares de palabras (sin red, determinista). Encuentra
  cláusulas con vocabulario parecido aunque no compartan la frase exacta.
- "voyage": modelo de embeddings de Voyage AI (recomendado por Anthropic) para búsqueda
  semántica real. Se recorta o rellena a la dimensión configurada.
"""

import hashlib
import math
import re

import httpx

from app.analisis.reglas_texto import normalizar
from app.config import get_settings

_VACIAS = set(
    "el la los las un una unos unas de del al a en y o u que se por para con sin su sus lo le les este esta "
    "estos estas dicho dicha cual cuales como mas pero si no ni es son sera seran ser haber hay".split()
)


def _tokens(texto: str) -> list[str]:
    palabras = [w for w in re.findall(r"[a-z0-9]+", normalizar(texto)) if w not in _VACIAS and len(w) > 2]
    # raíz simple: plurales y terminaciones frecuentes, para que "renovación" ≈ "renovará"
    raices = [w[:7] for w in palabras]
    return raices + [f"{a}_{b}" for a, b in zip(raices, raices[1:], strict=False)]


def local(texto: str, dim: int | None = None) -> list[float]:
    dim = dim or get_settings().embeddings_dimension
    v = [0.0] * dim
    for t in _tokens(texto):
        h = int.from_bytes(hashlib.blake2b(t.encode(), digest_size=8).digest(), "big")
        v[h % dim] += 1.0 if (h >> 63) & 1 else -1.0
    norma = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / norma for x in v]


async def vectorizar(textos: list[str], tipo: str = "document") -> list[list[float]]:
    s = get_settings()
    if s.embeddings_proveedor == "voyage" and s.voyage_api_key:
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.post(
                "https://api.voyageai.com/v1/embeddings",
                headers={"Authorization": f"Bearer {s.voyage_api_key}"},
                json={"input": textos, "model": "voyage-3-lite", "input_type": tipo,
                      "output_dimension": s.embeddings_dimension},
            )
        r.raise_for_status()
        return [d["embedding"][: s.embeddings_dimension] for d in r.json()["data"]]
    return [local(t) for t in textos]
