"""Datos de ejemplo. Todos los contratos, empresas y personas son ficticios.

    python -m app.cli seed

Crea un despacho con dos usuarios, seis reglas y cinco contratos (arrendamiento, servicios,
compraventa, laboral y confidencialidad). Cada contrato se genera como PDF y pasa por el
mismo proceso que uno subido por un usuario.
"""

import asyncio
import io
import uuid
from pathlib import Path

from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy import select, text

from app import archivos
from app.analisis import proceso
from app.db import SessionLocal
from app.models import Clausula, Comentario, Contrato, Despacho, EstadoRevision, Regla, Rol, TipoContrato, Usuario
from app.security import hashear

CONTRASENA_DEMO = "Demo-Contratos-2026"
EJEMPLOS = Path(__file__).parent / "ejemplos"

CONTRATOS = [
    ("arrendamiento", "Contrato de arrendamiento - Café La Nogalera.pdf", "Café La Nogalera", "Inmobiliaria Sierra Tarahumara"),
    ("servicios", "Servicios de software - Distribuidora Norteña.pdf", "Distribuidora Norteña de Alimentos", "Desarrollos Digitales Cumbres"),
    ("compraventa", "Compraventa de tractor - Nogaleras del Conchos.pdf", "Nogaleras del Conchos", "Roberto Galindo Terrazas"),
    ("laboral", "Contrato laboral - Coordinador de Rutas.pdf", "Logística del Desierto", "Javier Alonso Prieto Vega"),
    ("confidencialidad", "Convenio de confidencialidad - Paso del Norte.pdf", "Agroindustrias Paso del Norte", "Consultoría Financiera Altozano"),
]

REGLAS = [
    ("Terminación anticipada obligatoria", "Ningún contrato sin cláusula de terminación anticipada o rescisión.",
     {"tipo": "requiere_clausula", "clausula": "terminacion"}),
    ("Penalizaciones de máximo 20 %", "Las penas convencionales no pueden superar el 20 % del monto del contrato.",
     {"tipo": "max_penalizacion_pct", "valor": 20}),
    ("Renovación automática con 30 días de aviso", "Si el contrato se renueva solo, debe dar al menos 30 días para avisar que no se renueva.",
     {"tipo": "aviso_minimo_dias", "valor": 30}),
    ("Sin no competencia en contratos laborales", "No aceptamos cláusulas de no competencia en contratos de trabajo.",
     {"tipo": "prohibe_clausula", "clausula": "no_competencia", "contratos": ["laboral"]}),
    ("Tribunales de Chihuahua", "Los conflictos deben resolverse ante tribunales de la ciudad de Chihuahua.",
     {"tipo": "requiere_texto", "patron": "tribunales .{0,40}chihuahua"}),
    ("Garantía de cumplimiento", "La contraparte debe garantizar el cumplimiento con fianza, depósito o pagaré.", None),
]


def pdf_desde_texto(texto: str) -> bytes:
    """Convierte un contrato en texto plano a un PDF de aspecto real."""
    buf = io.BytesIO()
    titulo = ParagraphStyle("t", fontName="Times-Bold", fontSize=13, leading=17, alignment=1, spaceAfter=14)
    cuerpo = ParagraphStyle("c", fontName="Times-Roman", fontSize=10.5, leading=15, alignment=4, spaceAfter=8)
    seccion = ParagraphStyle("s", fontName="Times-Bold", fontSize=11, leading=15, alignment=1, spaceBefore=6, spaceAfter=8)
    bloques = [b.strip() for b in texto.strip().split("\n\n") if b.strip()]
    hecho = [Paragraph(bloques[0], titulo)]
    for b in bloques[1:]:
        estilo = seccion if b.isupper() and len(b) < 40 else cuerpo
        hecho.append(Paragraph(b.replace("\n", "<br/>"), estilo))
    hecho += [Spacer(1, 1.5 * cm), Paragraph("_______________________" + "&nbsp;" * 30 + "_______________________", cuerpo)]
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=2.5 * cm, rightMargin=2.5 * cm, topMargin=2.5 * cm,
                      bottomMargin=2.5 * cm).build(hecho)
    return buf.getvalue()


async def main() -> None:
    async with SessionLocal() as db:
        await db.execute(text("ALTER TABLE auditoria DISABLE TRIGGER USER"))
        for t in ["comentario", "resultado_regla", "clausula", "contrato", "regla", "auditoria", "sesion", "acceso_recurso", "usuario", "despacho"]:
            await db.execute(text(f"DELETE FROM {t}"))
        await db.execute(text("ALTER TABLE auditoria ENABLE TRIGGER USER"))

        desp = Despacho(nombre="Despacho Demo · Chihuahua")
        db.add(desp)
        await db.flush()
        ab = Usuario(despacho_id=desp.id, nombre_completo="Lic. Andrea Villalobos Terrazas", correo="abogado@ejemplo.mx",
                     contrasena_hash=hashear(CONTRASENA_DEMO), rol=Rol.abogado)
        asi = Usuario(despacho_id=desp.id, nombre_completo="Jorge Luis Ochoa Prieto", correo="asistente@ejemplo.mx",
                      contrasena_hash=hashear(CONTRASENA_DEMO), rol=Rol.asistente)
        db.add_all([ab, asi])
        await db.flush()
        for nombre, desc, verif in REGLAS:
            db.add(Regla(despacho_id=desp.id, nombre=nombre, descripcion=desc, verificacion=verif, creado_por=ab.id))
        ids = []
        for clave, archivo, cliente, contraparte in CONTRATOS:
            datos = pdf_desde_texto((EJEMPLOS / f"{clave}.txt").read_text())
            cid = uuid.uuid4()
            ruta = f"{desp.id}/{cid}.pdf.enc"
            archivos.guardar(ruta, datos)
            db.add(Contrato(id=cid, despacho_id=desp.id, nombre_archivo=archivo, clave_archivo=ruta, sha256=archivos.sha256(datos),
                            tamano_bytes=len(datos), cliente=cliente, contraparte=contraparte, tipo=TipoContrato(clave),
                            subido_por=asi.id))
            ids.append(cid)
        await db.commit()

    for cid in ids:
        await proceso.procesar(cid)

    # Avance de revisión realista: el arrendamiento a medias, con comentarios.
    async with SessionLocal() as db:
        clausulas = (await db.execute(select(Clausula).where(Clausula.contrato_id == ids[0]).order_by(Clausula.numero))).scalars().all()
        for x in clausulas[:4]:
            x.estado_revision, x.revisada_por = EstadoRevision.revisada, ab.id
        duda = next(x for x in clausulas if x.tipo.value == "renovacion")
        duda.estado_revision = EstadoRevision.con_duda
        db.add(Comentario(clausula_id=duda.id, autor_id=ab.id, contenido="Pedir 60 días de aviso y tope de incremento del 5 %."))
        moratorios = next(x for x in clausulas if "moratorio" in x.titulo.lower())
        db.add(Comentario(clausula_id=moratorios.id, autor_id=asi.id, contenido="El cliente dice que en otro local le cobraban 2 % mensual."))
        c = await db.get(Contrato, ids[0])
        c.estado = "en_revision"
        await db.commit()
    print(f"Seed listo. abogado@ejemplo.mx / asistente@ejemplo.mx · contraseña: {CONTRASENA_DEMO}")


if __name__ == "__main__":
    asyncio.run(main())
