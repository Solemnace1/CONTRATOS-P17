"""Envío de correo con backends intercambiables: consola (desarrollo), SMTP o Resend."""

import asyncio
import logging
import smtplib
from email.message import EmailMessage

import httpx

from app.config import get_settings

log = logging.getLogger("p17.correo")

# En modo consola los correos quedan aquí (útil en pruebas y en la demo local).
BANDEJA: list[dict] = []


class ErrorCorreo(Exception):
    pass


async def enviar(destino: str, asunto: str, html: str) -> None:
    s = get_settings()
    if s.correo_backend == "consola":
        BANDEJA.append({"para": destino, "asunto": asunto, "html": html})
        log.info("correo (consola) para=%s asunto=%s", destino, asunto)
        return
    if s.correo_backend == "resend":
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {s.resend_api_key}"},
                json={"from": s.correo_remitente, "to": [destino], "subject": asunto, "html": html},
            )
        if r.status_code >= 300:
            raise ErrorCorreo(f"Resend {r.status_code}: {r.text[:200]}")
        return
    if s.correo_backend == "smtp":
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = s.correo_remitente, destino, asunto
        msg.set_content("Este correo requiere un cliente compatible con HTML.")
        msg.add_alternative(html, subtype="html")

        def _mandar():
            with smtplib.SMTP(s.smtp_host, s.smtp_puerto, timeout=15) as srv:
                srv.starttls()
                if s.smtp_usuario:
                    srv.login(s.smtp_usuario, s.smtp_contrasena)
                srv.send_message(msg)

        try:
            await asyncio.to_thread(_mandar)
        except (smtplib.SMTPException, OSError) as e:
            raise ErrorCorreo(str(e)) from e
        return
    raise ErrorCorreo(f"Backend de correo desconocido: {s.correo_backend}")
