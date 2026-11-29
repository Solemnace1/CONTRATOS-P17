import io

import pymupdf
import pytest
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.db import SessionLocal
from app.models import Auditoria
from tests.conftest import pdf_ejemplo, subir

API = "/api/v1"


async def test_subir_y_analizar(asistente, mundo):
    r = await subir(asistente)
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    estado = (await asistente.get(f"{API}/contratos/{cid}/estado")).json()
    assert estado["etapa"] == "listo" and estado["progreso"] == 100
    d = (await asistente.get(f"{API}/contratos/{cid}")).json()
    assert d["tipo"] == "otro" or d["tipo"] == "arrendamiento"
    assert d["contraparte"] == "Inmobiliaria Sierra Tarahumara"  # detectada en el texto
    assert d["fecha_firma"] == "2026-11-20" and d["fecha_vencimiento"] == "2027-11-20"
    assert len(d["clausulas"]) == 11 and d["analizado_con"] == "reglas"
    assert d["riesgos"] == {"alto": 3, "medio": 2, "bajo": 0}
    c1 = d["clausulas"][0]
    assert {"titulo", "texto_original", "resumen", "riesgo", "explicacion_riesgo", "cita_riesgo"} <= c1.keys()
    reglas = {x["nombre"]: x["resultado"] for x in d["reglas"]}
    assert reglas["Penalizaciones de máximo 20 %"] == "falla"
    assert reglas["Renovación automática con 30 días de aviso"] == "falla"
    assert reglas["Terminación anticipada obligatoria"] == "cumple"
    assert d["reglas"][0]["resultado"] == "falla"  # lo que falla, primero
    # El texto se guarda cifrado en la BD
    async with SessionLocal() as db:
        crudo = (await db.execute(text("select texto_original from clausula limit 1"))).scalar()
    assert "ARRENDA" not in crudo


async def test_tipo_indicado_por_el_usuario_se_respeta(asistente, mundo):
    r = await subir(asistente, "laboral", "Logística del Desierto", tipo="laboral")
    d = (await asistente.get(f"{API}/contratos/{r.json()['id']}")).json()
    assert d["tipo"] == "laboral"
    assert {x["nombre"]: x["resultado"] for x in d["reglas"]}["Sin no competencia en contratos laborales"] == "falla"


@pytest.mark.parametrize("nombre,datos,codigo", [
    ("contrato.docx", b"PK\x03\x04", 422),
    ("falso.pdf", b"MZ esto no es pdf", 422),
    ("vacio.pdf", b"", 422),
    ("roto.pdf", b"%PDF-1.4 basura sin estructura", 422),
])
async def test_rechaza_archivos_invalidos(asistente, mundo, nombre, datos, codigo):
    r = await subir(asistente, datos=datos, archivo=nombre)
    assert r.status_code == codigo and r.json()["codigo"] == "archivo_invalido"


async def test_rechaza_pdf_con_contrasena_y_grande(asistente, mundo, monkeypatch):
    doc = pymupdf.open()
    doc.new_page().insert_text((72, 72), "secreto")
    protegido = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="x", owner_pw="y")
    r = await subir(asistente, datos=protegido, archivo="p.pdf")
    assert "contraseña" in r.json()["mensaje"]
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "max_archivo_mb", 0)
    assert (await subir(asistente)).status_code == 413


async def test_pdf_sin_texto_termina_en_error_y_se_reintenta(asistente, mundo, monkeypatch):
    doc = pymupdf.open()
    doc.new_page()
    r = await subir(asistente, datos=doc.tobytes(), archivo="blanco.pdf")
    cid = r.json()["id"]
    e = (await asistente.get(f"{API}/contratos/{cid}/estado")).json()
    assert e["etapa"] == "error" and "No se pudo leer texto" in e["error"]
    r = await asistente.post(f"{API}/contratos/{cid}/reintentar")
    assert r.status_code == 200
    assert (await asistente.get(f"{API}/contratos/{cid}/estado")).json()["etapa"] == "error"


def _pdf_escaneado() -> bytes:
    """Un contrato 'escaneado': solo imagen, sin texto seleccionable."""
    img = Image.new("L", (1700, 2200), 255)
    dib = ImageDraw.Draw(img)
    try:
        fuente = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
    except OSError:
        fuente = ImageFont.load_default(size=34)
    lineas = ["CONTRATO DE ARRENDAMIENTO", "", "CLAUSULAS", "", "PRIMERA. OBJETO. El arrendador da en arrendamiento",
              "una bodega a la arrendataria.", "", "SEGUNDA. RENTA. La arrendataria pagara una renta", "mensual de $9,000.00.",
              "", "TERCERA. RENOVACION. El contrato se renovara", "automaticamente por periodos iguales."]
    for i, linea in enumerate(lineas):
        dib.text((120, 150 + i * 60), linea, fill=0, font=fuente)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    doc = pymupdf.open()
    pagina = doc.new_page(width=612, height=792)
    pagina.insert_image(pagina.rect, stream=buf.getvalue())
    return doc.tobytes()


async def test_ocr_en_pdf_escaneado(asistente, mundo):
    r = await subir(asistente, datos=_pdf_escaneado(), archivo="escaneado.pdf", cliente="Bodegas Sur")
    d = (await asistente.get(f"{API}/contratos/{r.json()['id']}")).json()
    assert d["etapa"] == "listo", d.get("error")
    assert d["usado_ocr"] is True
    assert len(d["clausulas"]) == 3
    assert any(c["riesgo"] == "alto" for c in d["clausulas"])


async def test_lista_filtros_y_permisos(asistente, abogado, ajeno, mundo):
    a = (await subir(asistente)).json()
    await subir(asistente, "laboral", "Logística del Desierto", tipo="laboral")
    lista = (await asistente.get(f"{API}/contratos")).json()
    assert lista["total"] == 2 and lista["elementos"][0]["riesgos"]["alto"] >= 1
    assert (await asistente.get(f"{API}/contratos", params={"tipo": "laboral"})).json()["total"] == 1
    assert (await asistente.get(f"{API}/contratos", params={"buscar": "cafe nogalera"})).json()["total"] == 0
    assert (await asistente.get(f"{API}/contratos", params={"buscar": "Café"})).json()["total"] == 1
    assert (await asistente.get(f"{API}/contratos", params={"cliente": "café la nogalera"})).json()["total"] == 1
    # otro despacho no ve nada
    assert (await ajeno.get(f"{API}/contratos")).json()["total"] == 0
    assert (await ajeno.get(f"{API}/contratos/{a['id']}")).status_code == 404
    # solo el abogado elimina y exporta reportes
    assert (await asistente.delete(f"{API}/contratos/{a['id']}")).status_code == 403
    assert (await asistente.get(f"{API}/contratos/{a['id']}/reporte.pdf")).status_code == 403
    assert (await abogado.delete(f"{API}/contratos/{a['id']}")).status_code == 204
    assert (await abogado.get(f"{API}/contratos/{a['id']}")).status_code == 404


async def test_editar_con_version_y_reevaluar(asistente, mundo):
    c = (await subir(asistente, "laboral", "Logística del Desierto")).json()
    url = f"{API}/contratos/{c['id']}"
    r = await asistente.put(url, json={"version": 1, "tipo": "servicios", "estado": "firmado"})
    assert r.status_code == 200 and r.json()["version"] == 2
    d = (await asistente.get(url)).json()
    assert {x["nombre"]: x["resultado"] for x in d["reglas"]}["Sin no competencia en contratos laborales"] == "no_aplica"
    assert (await asistente.put(url, json={"version": 1, "cliente": "X"})).status_code == 409


async def test_revision_de_clausulas_y_progreso(asistente, abogado, mundo):
    c = (await subir(asistente, "confidencialidad", "Paso del Norte")).json()
    d = (await asistente.get(f"{API}/contratos/{c['id']}")).json()
    x = d["clausulas"][0]
    r = await asistente.put(f"{API}/clausulas/{x['id']}", json={"version": 1, "estado_revision": "con_duda"})
    assert r.json()["estado_revision"] == "con_duda" and r.json()["revisada_por"]
    assert (await asistente.get(f"{API}/contratos/{c['id']}/estado")).json()["estado"] == "en_revision"
    assert (await asistente.put(f"{API}/clausulas/{x['id']}", json={"version": 1, "estado_revision": "revisada"})).status_code == 409
    com = await abogado.post(f"{API}/clausulas/{x['id']}/comentarios", json={"contenido": "Revisar con el cliente"})
    assert com.status_code == 201 and com.json()["autor"]["nombre_completo"] == "Abogada"
    for cl in d["clausulas"]:
        version = 2 if cl["id"] == x["id"] else 1
        await asistente.put(f"{API}/clausulas/{cl['id']}", json={"version": version, "estado_revision": "revisada"})
    d2 = (await asistente.get(f"{API}/contratos/{c['id']}")).json()
    assert d2["progreso_revision"] == 100 and d2["estado"] == "revisado"
    assert d2["clausulas"][0]["comentarios"][0]["contenido"] == "Revisar con el cliente"
    lista = await asistente.get(f"{API}/contratos/{c['id']}/clausulas")
    assert len(lista.json()) == 9
    # volver a pendiente regresa el estado
    await asistente.put(f"{API}/clausulas/{x['id']}", json={"version": 3, "estado_revision": "pendiente"})
    assert (await asistente.get(f"{API}/contratos/{c['id']}/estado")).json()["estado"] == "en_revision"
    assert (await asistente.put(f"{API}/clausulas/00000000-0000-0000-0000-000000000000", json={"version": 1, "estado_revision": "revisada"})).status_code == 404


async def test_reporte_pdf(abogado, mundo):
    c = (await subir(abogado)).json()
    r = await abogado.get(f"{API}/contratos/{c['id']}/reporte.pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    with pymupdf.open(stream=r.content, filetype="pdf") as doc:
        texto = "".join(p.get_text() for p in doc)
    for frase in ["Revisión de contrato", "Resumen de riesgos", "Lista de verificación", "No cumple", "Detalle de cláusulas"]:
        assert frase in texto


async def test_descargar_original_auditado(asistente, mundo):
    datos = pdf_ejemplo("arrendamiento")
    c = (await subir(asistente, datos=datos)).json()
    r = await asistente.get(f"{API}/contratos/{c['id']}/original")
    assert r.content == datos
    async with SessionLocal() as db:
        acciones = set((await db.execute(select(Auditoria.accion).where(Auditoria.expediente_id == c["id"]))).scalars())
    assert {"subir", "analizar", "descargar"} <= acciones


async def test_auditoria_inmutable(abogado, asistente, mundo):
    await subir(asistente)
    async with SessionLocal() as db:
        with pytest.raises(DBAPIError):
            await db.execute(text("delete from auditoria"))
            await db.commit()
    assert (await abogado.get(f"{API}/auditoria", params={"accion": "subir"})).json()["total"] == 1
    assert (await asistente.get(f"{API}/auditoria")).status_code == 403
