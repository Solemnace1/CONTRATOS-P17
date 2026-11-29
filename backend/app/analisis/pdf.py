"""Lectura de PDFs: texto nativo con PyMuPDF y OCR con Tesseract como respaldo para páginas
escaneadas (las que casi no traen texto seleccionable)."""

import io
import logging

import pymupdf

from app.config import get_settings

log = logging.getLogger("contratos.pdf")


class PdfInvalido(ValueError):
    pass


def validar(nombre: str, datos: bytes) -> None:
    s = get_settings()
    if not datos:
        raise PdfInvalido("El archivo está vacío.")
    if len(datos) > s.max_archivo_mb * 1024 * 1024:
        raise PdfInvalido(f"El archivo supera {s.max_archivo_mb} MB.")
    if not nombre.lower().endswith(".pdf") or not datos.startswith(b"%PDF-"):
        raise PdfInvalido("Solo se aceptan archivos PDF.")
    try:
        with pymupdf.open(stream=datos, filetype="pdf") as doc:
            if doc.needs_pass:
                raise PdfInvalido("El PDF está protegido con contraseña. Quítala y vuelve a subirlo.")
            if doc.page_count == 0:
                raise PdfInvalido("El PDF no tiene páginas.")
    except PdfInvalido:
        raise
    except Exception as e:  # noqa: BLE001 — cualquier error de lectura = PDF dañado
        raise PdfInvalido("El PDF está dañado o no se puede leer.") from e


def _ocr(pagina: "pymupdf.Page") -> str:
    import pytesseract
    from PIL import Image

    pix = pagina.get_pixmap(dpi=200)
    img = Image.open(io.BytesIO(pix.tobytes("png")))
    return pytesseract.image_to_string(img, lang=get_settings().ocr_idioma)


def extraer_texto(datos: bytes) -> tuple[list[str], bool]:
    """Devuelve el texto de cada página y si hizo falta OCR."""
    minimo = get_settings().ocr_min_caracteres_pagina
    paginas: list[str] = []
    uso_ocr = False
    with pymupdf.open(stream=datos, filetype="pdf") as doc:
        for p in doc:
            texto = p.get_text("text") or ""
            if len(texto.strip()) < minimo:
                try:
                    ocr = _ocr(p)
                    if len(ocr.strip()) > len(texto.strip()):
                        texto, uso_ocr = ocr, True
                except Exception as e:  # noqa: BLE001 — sin Tesseract se sigue con el texto nativo
                    log.warning("OCR no disponible: %s", e)
            paginas.append(texto)
    return paginas, uso_ocr
