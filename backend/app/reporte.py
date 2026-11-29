"""Reporte de revisión en PDF para mandar al cliente: portada, resumen de riesgos, lista de
verificación contra las reglas del despacho y detalle de cada cláusula."""

import io
from datetime import UTC, datetime
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas import ContratoDetalle

MARINO = colors.HexColor("#1e3a5f")
GRIS = colors.HexColor("#4b5563")
LINEA = colors.HexColor("#e5e7eb")
COLOR_RIESGO = {"alto": colors.HexColor("#b42318"), "medio": colors.HexColor("#b45309"), "bajo": colors.HexColor("#15803d")}
NOMBRE_RIESGO = {"alto": "Riesgo alto", "medio": "Riesgo medio", "bajo": "Riesgo bajo", "ninguno": "Sin riesgo detectado"}
NOMBRE_RESULTADO = {"cumple": "Cumple", "falla": "No cumple", "no_aplica": "No aplica"}
COLOR_RESULTADO = {"cumple": colors.HexColor("#15803d"), "falla": colors.HexColor("#b42318"), "no_aplica": GRIS}
NOMBRE_REVISION = {"pendiente": "Pendiente", "revisada": "Revisada", "con_duda": "Con duda"}
TIPOS_CONTRATO = {"arrendamiento": "Arrendamiento", "servicios": "Prestación de servicios", "compraventa": "Compraventa",
                  "laboral": "Laboral", "confidencialidad": "Confidencialidad", "otro": "Otro"}


def _e(x) -> str:
    return escape(str(x)) if x not in (None, "") else "—"


def generar_reporte(c: ContratoDetalle, despacho: str) -> bytes:
    buf = io.BytesIO()
    base = getSampleStyleSheet()
    st = {
        "titulo": ParagraphStyle("t", parent=base["Title"], textColor=MARINO, fontSize=24, leading=28, alignment=TA_LEFT, spaceAfter=6),
        "sub": ParagraphStyle("s", parent=base["Normal"], textColor=GRIS, fontSize=11, leading=15),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], textColor=MARINO, fontSize=14, spaceBefore=14, spaceAfter=6),
        "h3": ParagraphStyle("h3", parent=base["Heading3"], fontSize=11, spaceBefore=8, spaceAfter=2),
        "n": ParagraphStyle("n", parent=base["Normal"], fontSize=9.5, leading=13),
        "cita": ParagraphStyle("c", parent=base["Normal"], fontSize=8.5, leading=12, textColor=GRIS, leftIndent=10,
                               borderColor=LINEA, borderWidth=0, borderPadding=0),
        "pie": ParagraphStyle("p", parent=base["Normal"], fontSize=8, textColor=GRIS),
    }

    def pie(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(GRIS)
        canvas.drawString(2 * cm, 1.2 * cm, f"{despacho} · Revisión de {c.nombre_archivo} · Confidencial")
        canvas.drawRightString(letter[0] - 2 * cm, 1.2 * cm, f"Página {doc.page}")
        canvas.restoreState()

    hecho: list = []
    hoy = datetime.now(UTC).strftime("%d/%m/%Y")
    hecho += [
        Spacer(1, 3 * cm),
        Paragraph("Revisión de contrato", st["titulo"]),
        Paragraph(_e(c.nombre_archivo), st["sub"]),
        Spacer(1, 1.2 * cm),
    ]
    datos = [
        ["Cliente", c.cliente], ["Contraparte", c.contraparte or "—"], ["Tipo", TIPOS_CONTRATO.get(c.tipo.value, c.tipo.value)],
        ["Fecha de firma", c.fecha_firma.strftime("%d/%m/%Y") if c.fecha_firma else "—"],
        ["Vencimiento", c.fecha_vencimiento.strftime("%d/%m/%Y") if c.fecha_vencimiento else "—"],
        ["Cláusulas", str(len(c.clausulas))], ["Revisadas", f"{c.progreso_revision} %"], ["Fecha del reporte", hoy],
        ["Preparado por", despacho],
    ]
    t = Table([[Paragraph(f"<b>{_e(a)}</b>", st["n"]), Paragraph(_e(b), st["n"])] for a, b in datos], colWidths=[4.5 * cm, 11 * cm])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, LINEA), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    hecho += [t, Spacer(1, 1.5 * cm), Paragraph(
        "Este reporte resume un análisis asistido. Cada riesgo indica qué revisar; la decisión final es del abogado responsable.",
        st["pie"]), PageBreak()]

    # Resumen de riesgos
    hecho.append(Paragraph("Resumen de riesgos", st["h2"]))
    cuenta = c.riesgos
    t = Table([["Alto", "Medio", "Bajo"], [str(cuenta.alto), str(cuenta.medio), str(cuenta.bajo)]], colWidths=[5 * cm] * 3)
    t.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 1), (-1, 1), 18),
        ("TEXTCOLOR", (0, 1), (0, 1), COLOR_RIESGO["alto"]), ("TEXTCOLOR", (1, 1), (1, 1), COLOR_RIESGO["medio"]),
        ("TEXTCOLOR", (2, 1), (2, 1), COLOR_RIESGO["bajo"]), ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("BOX", (0, 0), (-1, -1), 0.5, LINEA), ("INNERGRID", (0, 0), (-1, -1), 0.5, LINEA), ("TOPPADDING", (0, 1), (-1, 1), 8),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
    ]))
    hecho.append(t)
    orden = {"alto": 0, "medio": 1, "bajo": 2}
    riesgosas = sorted((x for x in c.clausulas if x.riesgo.value in orden), key=lambda x: (orden[x.riesgo.value], x.numero))
    for x in riesgosas:
        color = COLOR_RIESGO[x.riesgo.value].hexval()[2:]
        bloque = [Paragraph(f'<font color="#{color}"><b>{NOMBRE_RIESGO[x.riesgo.value]}</b></font> · Cláusula {x.numero}. {_e(x.titulo)}', st["h3"]),
                  Paragraph(_e(x.explicacion_riesgo), st["n"])]
        if x.cita_riesgo:
            bloque.append(Paragraph(f"«{_e(x.cita_riesgo)}»", st["cita"]))
        hecho.append(KeepTogether(bloque))
    if not riesgosas:
        hecho.append(Paragraph("No se detectaron riesgos.", st["n"]))

    # Lista de verificación
    hecho.append(Paragraph("Lista de verificación del despacho", st["h2"]))
    if c.reglas:
        filas = [[Paragraph("<b>Regla</b>", st["n"]), Paragraph("<b>Resultado</b>", st["n"]), Paragraph("<b>Evidencia</b>", st["n"])]]
        for r in c.reglas:
            col = COLOR_RESULTADO[r.resultado.value].hexval()[2:]
            filas.append([Paragraph(_e(r.nombre), st["n"]),
                          Paragraph(f'<font color="#{col}"><b>{NOMBRE_RESULTADO[r.resultado.value]}</b></font>', st["n"]),
                          Paragraph(_e(r.evidencia), st["n"])])
        t = Table(filas, colWidths=[5.5 * cm, 2.6 * cm, 8.4 * cm], repeatRows=1)
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, LINEA), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f3f4f6"))]))
        hecho.append(t)
    else:
        hecho.append(Paragraph("El despacho no tiene reglas activas.", st["n"]))

    # Detalle de cláusulas
    hecho += [PageBreak(), Paragraph("Detalle de cláusulas", st["h2"])]
    for x in c.clausulas:
        bloque = [Paragraph(f"{x.numero}. {_e(x.titulo)}", st["h3"]),
                  Paragraph(f"<b>Resumen:</b> {_e(x.resumen)}", st["n"]),
                  Paragraph(f"<b>Riesgo:</b> {NOMBRE_RIESGO[x.riesgo.value]} · <b>Revisión:</b> {NOMBRE_REVISION[x.estado_revision.value]}", st["n"])]
        for k in x.comentarios:
            bloque.append(Paragraph(f"<i>Comentario de {_e(k.autor.nombre_completo)}:</i> {_e(k.contenido)}", st["cita"]))
        hecho.append(KeepTogether(bloque))

    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=2 * cm, bottomMargin=2 * cm,
                            title=f"Revisión de {c.nombre_archivo}", author=despacho)
    doc.build(hecho, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()
