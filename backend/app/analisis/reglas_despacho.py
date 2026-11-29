"""Evaluación de las reglas del despacho contra un contrato.

Una regla puede traer `verificacion` (determinista, se evalúa siempre igual) o solo una
descripción en lenguaje natural (la evalúa la IA; sin IA queda "no aplica" con la nota de
que requiere revisión). Tipos de verificación:

- {"tipo": "requiere_clausula", "clausula": "terminacion"}
- {"tipo": "prohibe_clausula", "clausula": "no_competencia", "contratos": ["laboral"]}
- {"tipo": "max_penalizacion_pct", "valor": 20}
- {"tipo": "aviso_minimo_dias", "valor": 30}       (para renovación automática)
- {"tipo": "requiere_texto", "patron": "tribunales .{0,40}chihuahua"}
"""

import re
from dataclasses import dataclass

from app.analisis.reglas_texto import _dias, _porcentajes, normalizar

TIPOS_VERIFICACION = {"requiere_clausula", "prohibe_clausula", "max_penalizacion_pct", "aviso_minimo_dias", "requiere_texto"}


@dataclass
class ClausulaVista:
    numero: int
    tipo: str
    texto: str
    titulo: str = ""


@dataclass
class Evaluacion:
    resultado: str  # cumple | falla | no_aplica
    evidencia: str
    clausula_numero: int | None = None


def validar_verificacion(v: dict | None) -> str | None:
    if v is None:
        return None
    if v.get("tipo") not in TIPOS_VERIFICACION:
        return "Tipo de verificación desconocido."
    if v["tipo"] in ("max_penalizacion_pct", "aviso_minimo_dias") and not isinstance(v.get("valor"), int | float):
        return "La verificación necesita un valor numérico."
    if v["tipo"] in ("requiere_clausula", "prohibe_clausula") and not v.get("clausula"):
        return "Indica el tipo de cláusula."
    if v["tipo"] == "requiere_texto":
        try:
            re.compile(v.get("patron", ""))
        except re.error:
            return "El patrón no es válido."
    return None


def _nombre(n: int) -> str:
    return f"cláusula {n}"


def evaluar(verificacion: dict | None, clausulas: list[ClausulaVista], tipo_contrato: str) -> Evaluacion:
    if not verificacion:
        return Evaluacion("no_aplica", "Esta regla se escribe en lenguaje natural: la revisa la IA o el abogado.")
    t = verificacion["tipo"]
    if (contratos := verificacion.get("contratos")) and tipo_contrato not in contratos:
        return Evaluacion("no_aplica", "La regla no aplica a este tipo de contrato.")

    if t == "requiere_clausula":
        c = next((c for c in clausulas if c.tipo == verificacion["clausula"]), None)
        if c:
            return Evaluacion("cumple", f"Se encontró en la {_nombre(c.numero)} ({c.titulo}).", c.numero)
        return Evaluacion("falla", "El contrato no tiene una cláusula de este tipo.")

    if t == "prohibe_clausula":
        c = next((c for c in clausulas if c.tipo == verificacion["clausula"]), None)
        if c:
            return Evaluacion("falla", f"La {_nombre(c.numero)} ({c.titulo}) contiene lo que la regla prohíbe.", c.numero)
        return Evaluacion("cumple", "El contrato no contiene cláusulas de este tipo.")

    if t == "max_penalizacion_pct":
        penas = [c for c in clausulas if c.tipo == "penalizacion" or re.search(r"pena convencional|penalizacion", normalizar(c.texto))]
        if not penas:
            return Evaluacion("no_aplica", "El contrato no tiene penalizaciones.")
        for c in penas:
            pcts = _porcentajes(c.texto)
            if re.search(r"por cada dia", normalizar(c.texto)):
                return Evaluacion("falla", f"La {_nombre(c.numero)} cobra un porcentaje por cada día, sin tope.", c.numero)
            if pcts and max(pcts) > verificacion["valor"]:
                return Evaluacion("falla", f"La {_nombre(c.numero)} fija {max(pcts):g} %, más del {verificacion['valor']:g} % permitido.", c.numero)
        return Evaluacion("cumple", f"Ninguna penalización expresada en porcentaje supera el {verificacion['valor']:g} %.")

    if t == "aviso_minimo_dias":
        renov = [c for c in clausulas if c.tipo == "renovacion" or re.search(r"automatic", normalizar(c.texto))]
        if not renov:
            return Evaluacion("no_aplica", "El contrato no se renueva automáticamente.")
        c = renov[0]
        dias = _dias(c.texto)
        if not dias:
            return Evaluacion("falla", f"La {_nombre(c.numero)} no fija un plazo de aviso para evitar la renovación.", c.numero)
        if min(dias) < verificacion["valor"]:
            return Evaluacion("falla", f"La {_nombre(c.numero)} da {min(dias)} días de aviso; la regla pide {verificacion['valor']:g}.", c.numero)
        return Evaluacion("cumple", f"La {_nombre(c.numero)} da {min(dias)} días de aviso.", c.numero)

    # requiere_texto
    patron = re.compile(normalizar(verificacion.get("patron", "")))
    c = next((c for c in clausulas if patron.search(normalizar(c.texto))), None)
    if c:
        return Evaluacion("cumple", f"Se encontró en la {_nombre(c.numero)} ({c.titulo}).", c.numero)
    return Evaluacion("falla", "No se encontró el texto requerido en ninguna cláusula.")
