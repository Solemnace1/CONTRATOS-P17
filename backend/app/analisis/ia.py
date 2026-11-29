"""Análisis con Claude (API de Anthropic) mediante salida estructurada (tool use).

La separación en cláusulas la hace el código (reglas_texto.segmentar) para que las citas
y la numeración sean exactas; la IA clasifica, resume, evalúa el riesgo y revisa las
reglas escritas en lenguaje natural. Solo recibe el texto de las cláusulas, sin datos
personales (privacidad.redactar).

Si la API falla o tarda demasiado, el pipeline usa el analizador por reglas como respaldo.
"""

import asyncio
import json
import logging

from app.analisis.privacidad import redactar
from app.analisis.reglas_texto import ClausulaCruda
from app.config import get_settings

log = logging.getLogger("contratos.ia")

TIPOS = ["objeto", "plazo", "pago", "penalizacion", "terminacion", "confidencialidad", "renovacion", "no_competencia", "otra"]
RIESGOS = ["alto", "medio", "bajo", "ninguno"]

SISTEMA = """Eres un abogado mexicano que ayuda a otro abogado a revisar contratos. Para cada cláusula:
- Clasifícala en uno de los tipos permitidos.
- Resúmela en una sola frase en español claro, de máximo 25 palabras, que se lea en menos de 10 segundos. Sin jerga.
- Evalúa el riesgo para el cliente del despacho (alto, medio, bajo o ninguno). Fíjate sobre todo en penalizaciones, \
renovaciones automáticas, plazos cortos, cláusulas de no competencia, responsabilidad ilimitada, renuncias de derechos, \
intereses excesivos y terminación unilateral.
- Si hay riesgo, explícalo en una o dos frases en español claro y copia la cita textual exacta del fragmento que lo causa.
Nunca decides por el abogado: describe el riesgo y qué revisar. Responde solo con la herramienta."""

HERRAMIENTA_CLAUSULAS = {
    "name": "registrar_analisis",
    "description": "Registra el análisis de cada cláusula del contrato.",
    "input_schema": {
        "type": "object",
        "properties": {
            "clausulas": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "numero": {"type": "integer"},
                        "tipo": {"type": "string", "enum": TIPOS},
                        "resumen": {"type": "string"},
                        "riesgo": {"type": "string", "enum": RIESGOS},
                        "explicacion_riesgo": {"type": ["string", "null"]},
                        "cita": {"type": ["string", "null"]},
                    },
                    "required": ["numero", "tipo", "resumen", "riesgo"],
                },
            }
        },
        "required": ["clausulas"],
    },
}

HERRAMIENTA_REGLAS = {
    "name": "registrar_reglas",
    "description": "Registra si el contrato cumple cada regla del despacho.",
    "input_schema": {
        "type": "object",
        "properties": {
            "reglas": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "resultado": {"type": "string", "enum": ["cumple", "falla", "no_aplica"]},
                        "evidencia": {"type": "string"},
                        "clausula_numero": {"type": ["integer", "null"]},
                    },
                    "required": ["id", "resultado", "evidencia"],
                },
            }
        },
        "required": ["reglas"],
    },
}


class ErrorIA(Exception):
    pass


def _cliente():
    from anthropic import AsyncAnthropic

    s = get_settings()
    if not s.anthropic_api_key:
        raise ErrorIA("Falta ANTHROPIC_API_KEY.")
    return AsyncAnthropic(api_key=s.anthropic_api_key, timeout=s.ia_timeout_s, max_retries=1)


async def _llamar(herramienta: dict, contenido: str, max_tokens: int = 8000) -> dict:
    s = get_settings()
    try:
        r = await asyncio.wait_for(
            _cliente().messages.create(
                model=s.ia_modelo,
                max_tokens=max_tokens,
                system=SISTEMA,
                tools=[herramienta],
                tool_choice={"type": "tool", "name": herramienta["name"]},
                messages=[{"role": "user", "content": contenido}],
            ),
            timeout=s.ia_timeout_s,
        )
    except ErrorIA:
        raise
    except Exception as e:  # noqa: BLE001 — red, límites de uso, timeout…
        raise ErrorIA(f"La IA no respondió: {e}") from e
    bloque = next((b for b in r.content if getattr(b, "type", "") == "tool_use"), None)
    if bloque is None:
        raise ErrorIA("La IA no devolvió el formato esperado.")
    return bloque.input


async def analizar_clausulas(clausulas: list[ClausulaCruda], tipo_contrato: str) -> dict[int, dict]:
    """Devuelve {numero: {tipo, resumen, riesgo, explicacion_riesgo, cita}}."""
    resultado: dict[int, dict] = {}
    for i in range(0, len(clausulas), 25):  # contratos largos: en tandas
        lote = clausulas[i:i + 25]
        texto = "\n\n".join(f"[{c.numero}] {c.titulo}\n{redactar(c.texto)}" for c in lote)
        datos = await _llamar(HERRAMIENTA_CLAUSULAS, f"Tipo de contrato: {tipo_contrato}.\n\nCláusulas:\n\n{texto}")
        originales = {c.numero: c for c in lote}
        for x in datos.get("clausulas", []):
            n = x.get("numero")
            if n not in originales or x.get("tipo") not in TIPOS or x.get("riesgo") not in RIESGOS:
                continue
            cita = x.get("cita")
            # La cita debe existir en el texto: si la IA parafraseó, se descarta.
            if cita and " ".join(cita.split()) not in " ".join(originales[n].texto.split()):
                cita = None
            resultado[n] = {**x, "cita": cita, "resumen": str(x["resumen"])[:400]}
    if len(resultado) < len(clausulas):
        log.warning("La IA analizó %s de %s cláusulas; el resto usa el analizador por reglas", len(resultado), len(clausulas))
    return resultado


async def evaluar_reglas(reglas: list[tuple[str, str, str]], clausulas: list[ClausulaCruda]) -> dict[str, dict]:
    """reglas = [(id, nombre, descripción)] → {id: {resultado, evidencia, clausula_numero}}."""
    if not reglas:
        return {}
    texto = "\n\n".join(f"[{c.numero}] {c.titulo}\n{redactar(c.texto)}" for c in clausulas)
    lista = json.dumps([{"id": i, "nombre": n, "descripcion": d} for i, n, d in reglas], ensure_ascii=False)
    datos = await _llamar(
        HERRAMIENTA_REGLAS,
        f"Reglas del despacho:\n{lista}\n\nPara cada regla indica si el contrato la cumple, la incumple o no aplica, "
        f"con evidencia breve y el número de cláusula.\n\nCláusulas:\n\n{texto}",
        max_tokens=4000,
    )
    validos = {i for i, _, _ in reglas}
    return {x["id"]: x for x in datos.get("reglas", []) if x.get("id") in validos and x.get("resultado") in ("cumple", "falla", "no_aplica")}
