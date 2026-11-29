"""Pruebas del analizador por reglas, la privacidad, los embeddings y las reglas del despacho."""

from datetime import date

import pytest

from app.analisis import reglas_despacho as rd
from app.analisis.embeddings import local
from app.analisis.privacidad import redactar
from app.analisis.reglas_texto import analizar, clasificar, evaluar_riesgo, metadatos, resumir, segmentar
from tests.conftest import EJEMPLOS


def _ej(nombre):
    return (EJEMPLOS / f"{nombre}.txt").read_text()


@pytest.mark.parametrize("nombre,esperadas", [("arrendamiento", 11), ("servicios", 11), ("compraventa", 10), ("laboral", 10), ("confidencialidad", 9)])
def test_segmenta_todas_las_clausulas(nombre, esperadas):
    cs = segmentar(_ej(nombre))
    assert len(cs) == esperadas
    assert cs[0].titulo == "Objeto"
    assert all(not c.texto.lower().startswith("leído que fue") for c in cs)


def test_ordinales_con_y_sin_acento_y_numeros():
    texto = "CLÁUSULAS\n\nPRIMERA. OBJETO. Se vende un auto usado.\n\nSEPTIMA.- PAGO. Se paga $1,000.00 al mes.\n\nDÉCIMA PRIMERA. VIGENCIA. Tendrá una vigencia de 6 meses."
    assert [c.titulo for c in segmentar(texto)] == ["Objeto", "Pago", "Vigencia"]
    num = "1. Objeto del servicio de limpieza en oficinas.\n2. El cliente paga $5,000.00 mensuales por el servicio."
    assert len(segmentar(num)) == 2


def test_sin_numeracion_usa_parrafos():
    texto = ("El arrendador entrega la casa en buen estado y el arrendatario la recibe a su entera satisfacción.\n\n"
             "El arrendatario pagará la renta mensual de $8,000.00 dentro de los primeros cinco días de cada mes.")
    cs = segmentar(texto)
    assert len(cs) == 2 and cs[1].titulo.startswith("El arrendatario pagará")


def test_riesgos_sembrados_en_los_ejemplos():
    _, arr = analizar(_ej("arrendamiento"))
    altos = {c.titulo for c in arr if c.riesgo == "alto"}
    assert altos == {"Renovación", "Intereses moratorios", "Pena convencional"}
    renov = next(c for c in arr if c.titulo == "Renovación")
    assert "automáticamente" in renov.cita and "15" in renov.explicacion
    _, lab = analizar(_ej("laboral"))
    nc = next(c for c in lab if c.tipo == "no_competencia")
    assert nc.riesgo == "alto" and "art. 5 constitucional" in nc.explicacion
    _, srv = analizar(_ej("servicios"))
    assert next(c for c in srv if c.titulo == "Responsabilidad").riesgo == "alto"
    assert next(c for c in srv if c.titulo == "Penalización por retraso").riesgo == "alto"


@pytest.mark.parametrize("texto,nivel", [
    ("Se renovará automáticamente por periodos iguales con aviso de 60 días.", "medio"),
    ("Se renovará automáticamente por periodos iguales.", "alto"),
    ("Pagará una pena convencional del 5% del monto.", "medio"),
    ("Pagará una pena convencional del 25 por ciento del monto.", "alto"),
    ("Pagará intereses moratorios del 4% mensual.", "alto"),
    ("Deberá responder dentro de los 2 días siguientes.", "medio"),
    ("La confidencialidad será por tiempo indefinido.", "bajo"),
    ("El cliente pagará el precio en una sola exhibición.", "ninguno"),
])
def test_niveles_de_riesgo(texto, nivel):
    tipo = clasificar("", texto)
    assert evaluar_riesgo(tipo, texto)[0] == nivel


def test_resumenes_cortos_y_claros():
    assert resumir("pago", "La renta mensual será de $12,000.00 pagadera dentro de los 5 días.") == "Pago de $12,000.00 mensuales; vence a los 5 días."
    assert resumir("plazo", "Tendrá una vigencia de 24 (veinticuatro) meses.") == "Vigencia de 24 meses."
    assert resumir("otra", "Las partes convienen en que el inmueble se use solo como oficina.").startswith("El inmueble")
    largo = resumir("otra", " ".join(["palabra"] * 60) + ".")
    assert len(largo.split()) <= 29 and largo.endswith("…")


def test_metadatos():
    md = metadatos(_ej("arrendamiento"))
    assert md.tipo == "arrendamiento" and md.fecha_firma == date(2026, 11, 20) and md.meses_vigencia == 12
    assert md.partes[0].startswith("INMOBILIARIA SIERRA TARAHUMARA")
    assert metadatos("Documento sin datos").tipo == "otro"


def test_privacidad():
    t = "Escribir a ana@correo.mx o al 614 123 4567. RFC GOMA800101AB1, CURP GOMA800101HCHRRN09, CLABE 012345678901234567."
    r = redactar(t)
    for dato in ["ana@correo.mx", "614 123 4567", "GOMA800101AB1", "GOMA800101HCHRRN09", "012345678901234567"]:
        assert dato not in r
    assert "$18,500.00" in redactar("Renta de $18,500.00 mensuales")


def test_embeddings_locales():
    a, b, c = local("renovación automática del contrato"), local("el contrato se renovará automáticamente"), local("pago de la renta mensual")
    sim = lambda x, y: sum(i * j for i, j in zip(x, y, strict=True))  # noqa: E731
    assert len(a) == 256 and abs(sim(a, a) - 1) < 1e-9
    assert sim(a, b) > sim(a, c)


def test_reglas_del_despacho():
    vistas = [rd.ClausulaVista(1, "pago", "Renta de $10,000.00", "Renta"),
              rd.ClausulaVista(2, "renovacion", "Se renovará automáticamente con aviso de 45 días.", "Renovación"),
              rd.ClausulaVista(3, "penalizacion", "Pena convencional del 15%.", "Pena")]
    assert rd.evaluar({"tipo": "requiere_clausula", "clausula": "terminacion"}, vistas, "otro").resultado == "falla"
    assert rd.evaluar({"tipo": "requiere_clausula", "clausula": "pago"}, vistas, "otro").clausula_numero == 1
    assert rd.evaluar({"tipo": "aviso_minimo_dias", "valor": 30}, vistas, "otro").resultado == "cumple"
    assert rd.evaluar({"tipo": "aviso_minimo_dias", "valor": 60}, vistas, "otro").resultado == "falla"
    assert rd.evaluar({"tipo": "max_penalizacion_pct", "valor": 20}, vistas, "otro").resultado == "cumple"
    assert rd.evaluar({"tipo": "max_penalizacion_pct", "valor": 10}, vistas, "otro").resultado == "falla"
    assert rd.evaluar({"tipo": "prohibe_clausula", "clausula": "no_competencia"}, vistas, "otro").resultado == "cumple"
    assert rd.evaluar({"tipo": "prohibe_clausula", "clausula": "pago", "contratos": ["laboral"]}, vistas, "otro").resultado == "no_aplica"
    assert rd.evaluar({"tipo": "requiere_texto", "patron": "renta"}, vistas, "otro").resultado == "cumple"
    assert rd.evaluar({"tipo": "requiere_texto", "patron": "fianza"}, vistas, "otro").resultado == "falla"
    assert rd.evaluar(None, vistas, "otro").resultado == "no_aplica"
    sin = [rd.ClausulaVista(1, "pago", "Renta", "Renta")]
    assert rd.evaluar({"tipo": "aviso_minimo_dias", "valor": 30}, sin, "otro").resultado == "no_aplica"
    assert rd.evaluar({"tipo": "max_penalizacion_pct", "valor": 30}, sin, "otro").resultado == "no_aplica"
    diaria = [rd.ClausulaVista(1, "penalizacion", "Pagará el 1% por cada día de retraso.", "Pena")]
    assert rd.evaluar({"tipo": "max_penalizacion_pct", "valor": 30}, diaria, "otro").resultado == "falla"
    sin_aviso = [rd.ClausulaVista(1, "renovacion", "Se renovará automáticamente.", "R")]
    assert rd.evaluar({"tipo": "aviso_minimo_dias", "valor": 30}, sin_aviso, "otro").resultado == "falla"


@pytest.mark.parametrize("v,ok", [
    (None, True), ({"tipo": "x"}, False), ({"tipo": "max_penalizacion_pct"}, False), ({"tipo": "requiere_clausula"}, False),
    ({"tipo": "requiere_texto", "patron": "("}, False), ({"tipo": "requiere_texto", "patron": "fianza"}, True),
])
def test_validar_verificacion(v, ok):
    assert (rd.validar_verificacion(v) is None) is ok


def test_partes_conservan_acentos_y_contraparte():
    from app.analisis.reglas_texto import contraparte, metadatos

    texto = ("CONTRATO que celebran por una parte DISTRIBUIDORA NORTEÑA DE ALIMENTOS, S.A. DE C.V., a quien se denominará "
             "LA CLIENTE, y por la otra DESARROLLOS DIGITALES CUMBRES, S.C., en lo sucesivo EL PRESTADOR.")
    md = metadatos(texto)
    assert md.partes[0] == "DISTRIBUIDORA NORTEÑA DE ALIMENTOS"
    assert contraparte(md.partes, "Distribuidora Norteña de Alimentos") == "Desarrollos Digitales Cumbres"
    assert contraparte(md.partes, "Otro cliente") is None
