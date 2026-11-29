"""Analizador determinista de contratos en español (sin IA).

Se usa cuando no hay llave de la API, como respaldo si la IA falla y en las pruebas. La
demo del navegador usa una versión en TypeScript con las mismas reglas
(frontend/src/demo/analizador.ts), así que cualquier cambio aquí debe reflejarse allá.

Hace cuatro cosas:
1. Separa el texto en cláusulas (PRIMERA., SEGUNDA.-, CLÁUSULA 3, 4. …).
2. Clasifica cada cláusula por tipo.
3. Detecta riesgos típicos y los explica en lenguaje claro, con la cita textual.
4. Resume cada cláusula en una frase corta.
"""

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date

ORDINALES = [
    "primera", "segunda", "tercera", "cuarta", "quinta", "sexta", "septima", "octava", "novena", "decima",
    "decima primera", "decima segunda", "decima tercera", "decima cuarta", "decima quinta", "decima sexta",
    "decima septima", "decima octava", "decima novena", "vigesima", "vigesima primera", "vigesima segunda",
    "vigesima tercera", "vigesima cuarta", "vigesima quinta",
]
_VOCAL = {"a": "[aá]", "e": "[eé]", "i": "[ií]", "o": "[oó]", "u": "[uú]"}


def _flexible(palabra: str) -> str:
    """'septima' → s[eé]pt[ií]m[aá]: acepta la palabra con o sin acentos."""
    return "".join(_VOCAL.get(c, c) for c in palabra).replace(" ", r"[\s-]*")


_ORD = "|".join(sorted((_flexible(o) for o in ORDINALES), key=len, reverse=True))
# Encabezado de cláusula al inicio de línea: "PRIMERA.", "DÉCIMA PRIMERA.-", "CLÁUSULA 3.", "Cláusula Tercera:", "4. "
_ENCABEZADO = re.compile(
    rf"^\s*(?:cl[aá]usula\s+)?(?P<n>{_ORD}|\d{{1,2}})\s*(?:[.:)\-–—]+)\s*(?P<resto>.*)$",
    re.IGNORECASE | re.MULTILINE,
)


def sin_acentos(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def normalizar(s: str) -> str:
    return re.sub(r"\s+", " ", sin_acentos(s).lower()).strip()


_VARIANTES = {"a": "[aáàä]", "e": "[eéèë]", "i": "[iíìï]", "o": "[oóòö]", "u": "[uúùü]", "n": "[nñ]"}


def original(texto: str, normal: str) -> str:
    """Recupera del texto original (con acentos y ñ) un fragmento encontrado en el texto normalizado."""
    patron = "".join(r"\s+" if c == " " else _VARIANTES.get(c, re.escape(c)) for c in normal)
    m = re.search(patron, texto, re.I)
    return re.sub(r"\s+", " ", m.group(0)) if m else normal


def contraparte(partes: list[str], cliente: str) -> str | None:
    """De las dos partes del contrato, la que no es el cliente; None si no se puede saber."""
    if len(partes) != 2:
        return None
    c = normalizar(cliente)

    def es_cliente(p: str) -> bool:
        q = re.sub(r",? s\.? ?a\.?( de c\.? ?v\.?)?$", "", normalizar(p))
        return q in c or c in q or q.split(" ")[:2] == c.split(" ")[:2]

    i = next((k for k, p in enumerate(partes) if es_cliente(p)), None)
    if i is None:
        return None
    nombre = re.sub(r"(^|\s)\S", lambda m: m.group(0).upper(), partes[1 - i].lower())
    nombre = re.sub(r"\b(De|Del|La|Las|Los|Y)\b", lambda m: m.group(0).lower(), nombre)
    return re.sub(r"\bS\.a\.", "S.A.", re.sub(r"\bC\.v\.", "C.V.", nombre, flags=re.I), flags=re.I)


@dataclass
class ClausulaCruda:
    numero: int
    titulo: str
    texto: str


@dataclass
class ClausulaAnalizada:
    numero: int
    titulo: str
    texto: str
    tipo: str
    resumen: str
    riesgo: str = "ninguno"
    explicacion: str | None = None
    cita: str | None = None


@dataclass
class Metadatos:
    tipo: str = "otro"
    partes: list[str] = field(default_factory=list)
    fecha_firma: date | None = None
    meses_vigencia: int | None = None


# ---------------------------------------------------------------- 1. segmentación


def segmentar(texto: str) -> list[ClausulaCruda]:
    texto = texto.replace("\r", "")
    # Si hay una sección "CLÁUSULAS", se empieza ahí (se saltan antecedentes y declaraciones).
    m = re.search(r"^\s*c\s*l\s*[aá]\s*u\s*s\s*u\s*l\s*a\s*s\s*:?\s*$", texto, re.IGNORECASE | re.MULTILINE)
    cuerpo = texto[m.end():] if m else texto
    marcas = [x for x in _ENCABEZADO.finditer(cuerpo) if _parece_encabezado(x)]
    clausulas: list[ClausulaCruda] = []
    for i, x in enumerate(marcas):
        fin = marcas[i + 1].start() if i + 1 < len(marcas) else len(cuerpo)
        bloque = cuerpo[x.start():fin]
        # Se corta en la zona de firmas.
        bloque = re.split(r"\n\s*(?:le[ií]do que fue|firman? (?:de conformidad|al calce)|_{5,})", bloque, flags=re.IGNORECASE)[0]
        resto = x.group("resto").strip()
        titulo, inicio = _titulo_y_cuerpo(resto)
        texto_c = re.sub(r"\s+", " ", f"{inicio} {bloque[x.end() - x.start():]}").strip()
        if len(texto_c) < 15:
            continue
        clausulas.append(ClausulaCruda(numero=len(clausulas) + 1, titulo=titulo, texto=texto_c))
    if not clausulas:
        # Sin numeración reconocible: se divide por párrafos largos.
        parrafos = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", cuerpo)]
        for p in (p for p in parrafos if len(p) > 60):
            clausulas.append(ClausulaCruda(numero=len(clausulas) + 1, titulo=_titulo_desde_texto(p), texto=p))
    return clausulas


def _parece_encabezado(m: re.Match) -> bool:
    n = m.group("n")
    if n.isdigit():
        # "4. " solo cuenta como cláusula si sigue un título en mayúsculas o texto sustancial.
        resto = m.group("resto").strip()
        return bool(resto) and (resto[:1].isupper())
    return True


def _titulo_y_cuerpo(resto: str) -> tuple[str, str]:
    """'OBJETO. El arrendador da…' → ('Objeto', 'El arrendador da…'). Sin título explícito,
    el título se toma de las primeras palabras y el texto se conserva completo."""
    t = re.match(r"^([A-ZÁÉÍÓÚÑ0-9 ,/()\-]{3,80})[.:\-–]+\s*(.*)$", resto)
    if t and t.group(1).strip() and t.group(1).upper() == t.group(1):
        return t.group(1).strip().capitalize(), t.group(2)
    return _titulo_desde_texto(resto), resto


def _titulo_desde_texto(texto: str) -> str:
    palabras = re.sub(r"\s+", " ", texto).strip().split(" ")
    return " ".join(palabras[:6]).rstrip(",.;:") + ("…" if len(palabras) > 6 else "")


# ---------------------------------------------------------------- 2. clasificación

TIPOS = [
    ("no_competencia", r"no compet|competencia desleal|abstendr[aá] de .{0,60}(competen|similar)|no podr[aá] .{0,80}(competidor|giro similar|actividad similar)"),
    ("renovacion", r"renovar|renovaci[oó]n|prorrog|pr[oó]rroga"),
    ("penalizacion", r"pena convencional|penalizaci[oó]n|\bmulta|indemnizaci[oó]n|da[nñ]os y perjuicios"),
    ("terminacion", r"rescisi[oó]n|rescindir|terminaci[oó]n|dar por terminad|podr[aá] terminar|terminar el presente"),
    ("confidencialidad", r"confidencial|secreto|informaci[oó]n reservada"),
    ("pago", r"\bpago|precio|renta|contraprestaci[oó]n|honorarios|salario|\$\s?\d|pesos"),
    ("plazo", r"vigencia|plazo|duraci[oó]n|a partir de la fecha"),
    ("objeto", r"\bobjeto\b|se obliga a (prestar|entregar|vender|arrendar)|da en arrendamiento|enajena|transmite la propiedad"),
]


def clasificar(titulo: str, texto: str) -> str:
    t, x = normalizar(titulo), normalizar(texto)
    for tipo, patron in TIPOS:
        if re.search(sin_acentos(patron), t):
            return tipo
    for tipo, patron in TIPOS:
        if re.search(sin_acentos(patron), x):
            return tipo
    return "otra"


# ---------------------------------------------------------------- 3. riesgos

_NUM_PALABRA = {
    "un": 1, "uno": 1, "una": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7, "ocho": 8,
    "nueve": 9, "diez": 10, "quince": 15, "veinte": 20, "treinta": 30, "sesenta": 60, "noventa": 90,
}


def _dias(texto: str) -> list[int]:
    n = normalizar(texto)
    dias = [int(d) for d in re.findall(r"(\d{1,3})\s*(?:\([a-z ]+\))?\s*dias", n)]
    dias += [_NUM_PALABRA[w] for w in re.findall(r"\b(" + "|".join(_NUM_PALABRA) + r")\s+dias", n)]
    return dias


def _porcentajes(texto: str) -> list[float]:
    return [float(p.replace(",", ".")) for p in re.findall(r"(\d{1,3}(?:[.,]\d+)?)\s*(?:%|por ciento)", normalizar(texto))]


def _cita(texto: str, patron: str) -> str:
    """Frase del texto original donde aparece el patrón (para mostrar la evidencia)."""
    frases = re.split(r"(?<=[.;])\s+", texto)
    for f in frases:
        if re.search(patron, normalizar(f)):
            return f.strip()[:400]
    return frases[0].strip()[:400]


def evaluar_riesgo(tipo: str, texto: str, tipo_contrato: str = "otro") -> tuple[str, str | None, str | None]:
    n = normalizar(texto)
    hallazgos: list[tuple[int, str, str, str]] = []  # (peso, nivel, explicación, patrón de cita)

    if re.search(r"no compet|abstendr[a] de .{0,60}(competen|similar)|no podra .{0,80}(competidor|giro similar|actividad similar)", n):
        exp = "Prohíbe trabajar o hacer negocios con la competencia."
        if tipo_contrato == "laboral":
            exp += " En un contrato de trabajo esta prohibición suele ser inválida porque limita la libertad de trabajo (art. 5 constitucional)."
        hallazgos.append((3, "alto", exp, r"compet|similar"))

    if re.search(r"(renovar|prorrog|prorroga).{0,80}automatic|automatic.{0,80}(renov|prorrog)", n):
        avisos = [d for d in _dias(texto)]
        if not avisos:
            hallazgos.append((3, "alto", "Se renueva sola y no fija un plazo para avisar que no se quiere renovar. Pide al menos 30 días de aviso.", r"automatic"))
        elif min(avisos) < 30:
            hallazgos.append((3, "alto", f"Se renueva sola si nadie avisa con {min(avisos)} días de anticipación: es poco tiempo y es fácil que se pase. Pide al menos 30 días o anota la fecha.", r"automatic"))
        else:
            hallazgos.append((2, "medio", f"Se renueva automáticamente salvo aviso con {min(avisos)} días de anticipación. Anota la fecha para no quedar atado otro periodo.", r"automatic"))

    if re.search(r"pena convencional|penalizacion|\bmulta|por cada dia de retraso", n):
        pcts = _porcentajes(texto)
        if re.search(r"por cada dia", n):
            hallazgos.append((3, "alto", "Cobra una penalización por cada día de retraso, sin tope. El monto puede crecer sin límite.", r"por cada dia"))
        elif pcts and max(pcts) >= 20:
            hallazgos.append((3, "alto", f"La penalización es del {max(pcts):g} %, un monto alto. Revisa si es proporcional al daño real.", r"%|por ciento"))
        else:
            hallazgos.append((2, "medio", "Hay una penalización por incumplimiento. Verifica el monto y a quién se le aplica.", r"pena|penalizacion|multa"))

    if re.search(r"intereses? moratorios?", n):
        pcts = _porcentajes(texto)
        if pcts and max(pcts) > 3 and "mensual" in n:
            hallazgos.append((3, "alto", f"Intereses moratorios del {max(pcts):g} % mensual: muy por encima de lo usual y podrían considerarse usura.", r"moratori"))

    if re.search(r"responsabilidad (?:sera )?ilimitada|de manera ilimitada|renuncia a (?:cualquier|toda) (?:accion|reclamacion)", n):
        hallazgos.append((3, "alto", "Una de las partes asume responsabilidad sin límite o renuncia a reclamar. Conviene ponerle tope.", r"ilimitad|renuncia"))

    if tipo == "terminacion" and re.search(r"(sin responsabilidad|sin necesidad de declaracion judicial|en cualquier momento)", n):
        if not re.search(r"ambas partes|cualquiera de las partes", n):
            hallazgos.append((2, "medio", "Solo una de las partes puede terminar el contrato en cualquier momento. Revisa si tu cliente también puede.", r"cualquier momento|sin responsabilidad"))

    cortos = [d for d in _dias(texto) if d <= 5]
    if cortos and tipo in ("pago", "plazo", "terminacion", "otra", "objeto"):
        hallazgos.append((2, "medio", f"Da solo {min(cortos)} día(s) para cumplir o responder. Es un plazo muy corto en la práctica.", r"dias"))

    if tipo == "confidencialidad" and re.search(r"indefinid|perpetu|sin limite de tiempo", n):
        hallazgos.append((1, "bajo", "La confidencialidad no tiene fecha de fin. Es común, pero confirma que tu cliente pueda cumplirla.", r"indefinid|perpetu|sin limite"))

    if re.search(r"renuncia(?:n)? (?:expresamente )?al fuero|tribunales de (?!la ciudad de chihuahua)", n):
        hallazgos.append((1, "bajo", "Fija los tribunales que resolverán un conflicto. Revisa que no le quede lejos a tu cliente.", r"fuero|tribunales"))

    if not hallazgos:
        return "ninguno", None, None
    hallazgos.sort(key=lambda h: h[0], reverse=True)
    peso, nivel, exp, pat = hallazgos[0]
    extra = [h[2] for h in hallazgos[1:3]]
    return nivel, " ".join([exp, *extra]), _cita(texto, pat)


# ---------------------------------------------------------------- 4. resumen

_RELLENO = re.compile(
    r"^(las partes (convienen|acuerdan|pactan) (en )?(que )?|ambas partes (convienen|acuerdan) (en )?(que )?|"
    r"para efectos del presente contrato,? |en virtud de lo anterior,? )",
    re.IGNORECASE,
)


def resumir(tipo: str, texto: str) -> str:
    montos = re.findall(r"\$\s?[\d,]+(?:\.\d{2})?", texto)
    meses = re.findall(r"(\d{1,2})\s*\(?[a-zA-Záéíóú ]*\)?\s*meses", texto)
    dias = _dias(texto)
    pcts = _porcentajes(texto)
    if tipo == "pago" and montos:
        periodo = "mensuales" if re.search(r"mensual|cada mes", texto, re.I) else ""
        return f"Pago de {montos[0]} {periodo}".strip() + (f"; vence a los {min(dias)} días." if dias else ".")
    if tipo == "plazo" and meses:
        return f"Vigencia de {meses[0]} meses."
    if tipo == "penalizacion":
        if pcts:
            return f"Penalización del {max(pcts):g} % por incumplimiento."
        if montos:
            return f"Penalización de {montos[0]} por incumplimiento."
    if tipo == "renovacion":
        return "Se renueva automáticamente" + (f" salvo aviso con {min(dias)} días de anticipación." if dias else " sin plazo de aviso claro.")
    if tipo == "no_competencia":
        return "Prohíbe trabajar para la competencia o en actividades similares."
    if tipo == "confidencialidad":
        return "Obliga a guardar en secreto la información del otro" + (" sin fecha de fin." if re.search(r"indefinid|perpetu", texto, re.I) else ".")
    frase = re.split(r"(?<=[.;])\s+", texto.strip())[0]
    frase = _RELLENO.sub("", frase).strip()
    palabras = frase.split()
    corto = " ".join(palabras[:28]) + ("…" if len(palabras) > 28 else "")
    return corto[:1].upper() + corto[1:]


# ---------------------------------------------------------------- metadatos del contrato

_MESES = {m: i + 1 for i, m in enumerate(["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"])}


def metadatos(texto: str) -> Metadatos:
    n = normalizar(texto[:3000])
    md = Metadatos()
    for tipo, patron in [
        ("arrendamiento", r"contrato de arrendamiento"), ("servicios", r"prestacion de servicios"),
        ("compraventa", r"contrato de compraventa|compra ?venta"), ("laboral", r"contrato individual de trabajo|relacion de trabajo|contrato de trabajo"),
        ("confidencialidad", r"confidencialidad|no divulgacion"),
    ]:
        if re.search(patron, n):
            md.tipo = tipo
            break
    partes = re.findall(r"(?:por una parte|y por la otra|por otra parte)[, ]+(?:la empresa |el senor |la senora |el c\. |la c\. )?([a-z0-9 .,&]{3,80}?)(?:,| a quien| en lo sucesivo| representad)", n)
    md.partes = [original(texto, p.strip(" ,.")).upper() for p in partes][:2]
    # La fecha de firma suele ser la última fecha del documento ("a los 20 días de noviembre de 2026").
    fechas = list(re.finditer(r"(\d{1,2}) (?:dias )?(?:del mes )?de (" + "|".join(_MESES) + r") (?:del ano |de )?(\d{4})", sin_acentos(texto.lower())))
    f = fechas[-1] if fechas else None
    if f:
        try:
            md.fecha_firma = date(int(f.group(3)), _MESES[f.group(2)], int(f.group(1)))
        except ValueError:
            pass
    v = re.search(r"vigencia de (\d{1,2})\s*\(?[a-z ]*\)?\s*meses", n) or re.search(r"(\d{1,2})\s*\(?[a-z ]*\)?\s*meses", n)
    if v:
        md.meses_vigencia = int(v.group(1))
    return md


def analizar(texto: str, tipo_contrato: str | None = None) -> tuple[Metadatos, list[ClausulaAnalizada]]:
    md = metadatos(texto)
    tipo_c = tipo_contrato or md.tipo
    salida = []
    for c in segmentar(texto):
        tipo = clasificar(c.titulo, c.texto)
        riesgo, exp, cita = evaluar_riesgo(tipo, c.texto, tipo_c)
        salida.append(ClausulaAnalizada(c.numero, c.titulo, c.texto, tipo, resumir(tipo, c.texto), riesgo, exp, cita))
    return md, salida
