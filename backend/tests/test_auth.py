from datetime import UTC, datetime, timedelta

import pyotp
from sqlalchemy import select

from app import correo
from app.db import SessionLocal
from app.models import Auditoria, Usuario
from app.security import crear_token_recuperacion
from tests.conftest import CONTRASENA

URL = "/api/v1/auth"


async def test_login_y_me(anonimo, mundo):
    r = await anonimo.post(f"{URL}/login", json={"correo": "AB@x.mx", "contrasena": CONTRASENA})
    assert r.status_code == 200
    datos = r.json()
    assert datos["debe_configurar_2fa"] is True  # abogado sin 2FA
    assert "p17_refresh" in r.cookies
    assert "httponly" in r.headers["set-cookie"].lower()
    me = await anonimo.get(f"{URL}/me", headers={"Authorization": f"Bearer {datos['access_token']}"})
    assert me.json()["rol"] == "abogado"


async def test_login_incorrecto_no_revela_usuario(anonimo, mundo):
    a = await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": "mala-mala-mala"})
    b = await anonimo.post(f"{URL}/login", json={"correo": "nadie@x.mx", "contrasena": "mala-mala-mala"})
    assert a.status_code == b.status_code == 401
    assert a.json()["codigo"] == b.json()["codigo"] == "credenciales_invalidas"


async def test_rutas_protegidas(anonimo, mundo):
    assert (await anonimo.get("/api/v1/contratos")).status_code == 401
    r = await anonimo.get("/api/v1/contratos", headers={"Authorization": "Bearer basura"})
    assert r.status_code == 401


async def test_limite_por_ip(anonimo, mundo):
    for _ in range(5):
        await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": "x"})
    r = await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA})
    assert r.status_code == 429


async def test_bloqueo_de_cuenta(anonimo, mundo):
    from app.routers.auth import limitador_login

    for i in range(10):
        limitador_login.reiniciar()
        await anonimo.post(f"{URL}/login", json={"correo": "asi@x.mx", "contrasena": f"mal{i}"})
    limitador_login.reiniciar()
    r = await anonimo.post(f"{URL}/login", json={"correo": "asi@x.mx", "contrasena": CONTRASENA})
    assert r.status_code == 423
    assert any("bloqueó" in m["asunto"] for m in correo.BANDEJA)


async def test_refresh_rota_y_detecta_reuso(anonimo, mundo):
    await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA})
    viejo = anonimo.cookies.get("p17_refresh")
    r = await anonimo.post(f"{URL}/refresh")
    assert r.status_code == 200
    nuevo = anonimo.cookies.get("p17_refresh")
    assert nuevo != viejo
    # Alguien reutiliza el refresh viejo: se revocan todas las sesiones
    async def con(token):
        anonimo.cookies.clear()
        return await anonimo.post(f"{URL}/refresh", headers={"Cookie": f"p17_refresh={token}"})

    assert (await con(viejo)).status_code == 401
    assert (await con(nuevo)).status_code == 401
    async with SessionLocal() as db:
        acciones = (await db.execute(select(Auditoria.accion))).scalars().all()
    assert "reuso_refresh" in acciones


async def test_refresh_sin_cookie(anonimo, mundo):
    assert (await anonimo.post(f"{URL}/refresh")).status_code == 401


async def test_logout_invalida_access(abogado):
    assert (await abogado.post(f"{URL}/logout")).status_code == 204
    assert (await abogado.get(f"{URL}/me")).status_code == 401


async def test_logout_todas(abogado):
    assert (await abogado.post(f"{URL}/logout-todas")).status_code == 204
    assert (await abogado.get(f"{URL}/me")).status_code == 401


async def test_flujo_2fa(abogado, anonimo):
    inicio = (await abogado.post(f"{URL}/me/2fa")).json()
    assert inicio["uri"].startswith("otpauth://")
    assert (await abogado.post(f"{URL}/me/2fa/confirmar", json={"codigo": "000000"})).status_code == 400
    codigo = pyotp.TOTP(inicio["secreto"]).now()
    assert (await abogado.post(f"{URL}/me/2fa/confirmar", json={"codigo": codigo})).json()["totp_activo"]
    sin = await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA})
    assert sin.json()["codigo"] == "requiere_2fa"
    mal = await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA,
                                                   "codigo_totp": "123456"})
    assert mal.json()["codigo"] == "codigo_2fa_invalido"
    ok = await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA,
                                                  "codigo_totp": codigo})
    assert ok.status_code == 200 and ok.json()["debe_configurar_2fa"] is False
    # El secreto se guarda cifrado en la BD
    async with SessionLocal() as db:
        from sqlalchemy import text

        crudo = (await db.execute(text("select totp_secreto from usuario where correo='ab@x.mx'"))).scalar()
    assert crudo != inicio["secreto"]


async def test_cambiar_contrasena(abogado):
    r = await abogado.put(f"{URL}/me/contrasena", json={"actual": "otra", "nueva": "Nueva-Segura-2026x"})
    assert r.status_code == 400
    r = await abogado.put(f"{URL}/me/contrasena", json={"actual": CONTRASENA, "nueva": "123456789012"})
    assert r.json()["codigo"] == "contrasena_debil"
    r = await abogado.put(f"{URL}/me/contrasena", json={"actual": CONTRASENA, "nueva": "Nueva-Segura-2026x"})
    assert r.status_code == 204
    assert (await abogado.get(f"{URL}/me")).status_code == 200  # la sesión actual sigue


async def test_recuperar_y_restablecer(anonimo, mundo):
    assert (await anonimo.post(f"{URL}/recuperar", json={"correo": "nadie@x.mx"})).status_code == 202
    assert correo.BANDEJA == []
    assert (await anonimo.post(f"{URL}/recuperar", json={"correo": "asi@x.mx"})).status_code == 202
    assert "restablecer?token=" in correo.BANDEJA[-1]["html"]
    async with SessionLocal() as db:
        u = (await db.execute(select(Usuario).where(Usuario.correo == "asi@x.mx"))).scalar_one()
        token = crear_token_recuperacion(u.id, u.contrasena_hash)
    r = await anonimo.post(f"{URL}/restablecer", json={"token": token, "nueva": "Restablecida-2026!"})
    assert r.status_code == 204
    # De un solo uso
    r = await anonimo.post(f"{URL}/restablecer", json={"token": token, "nueva": "Otra-Distinta-2026!"})
    assert r.json()["codigo"] == "token_invalido"
    assert (await anonimo.post(f"{URL}/restablecer", json={"token": "x", "nueva": "Otra-Distinta-2026!"})
            ).status_code == 400
    r = await anonimo.post(f"{URL}/login", json={"correo": "asi@x.mx", "contrasena": "Restablecida-2026!"})
    assert r.status_code == 200


async def test_sesiones_y_preferencias(abogado):
    s = (await abogado.get(f"{URL}/sesiones")).json()
    assert len(s) == 1 and s[0]["actual"]
    r = await abogado.put(f"{URL}/me/preferencias", json={"sin_pendientes": False, "plazos_24h": True})
    assert r.json()["preferencias_alertas"]["sin_pendientes"] is False
    assert (await abogado.delete(f"{URL}/sesiones/{s[0]['id']}")).status_code == 204
    assert (await abogado.get(f"{URL}/me")).status_code == 401


async def test_sesion_expirada(anonimo, mundo):
    await anonimo.post(f"{URL}/login", json={"correo": "ab@x.mx", "contrasena": CONTRASENA})
    async with SessionLocal() as db:
        from sqlalchemy import update

        from app.models import Sesion

        await db.execute(update(Sesion).values(expira_en=datetime.now(UTC) - timedelta(minutes=1)))
        await db.commit()
    assert (await anonimo.post(f"{URL}/refresh")).status_code == 401
