import os
import tempfile

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://p17:p17@localhost:5432/contratos_test")
os.environ["CORREO_BACKEND"] = "consola"
os.environ["ALMACENAMIENTO_DIR"] = tempfile.mkdtemp(prefix="contratos-test-")
os.environ["ENTORNO"] = "test"
os.environ["IA_PROVEEDOR"] = "reglas"

from dataclasses import dataclass  # noqa: E402
from pathlib import Path  # noqa: E402

import httpx  # noqa: E402
import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402

from alembic import command  # noqa: E402
from app import correo  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Despacho, Regla, Rol, Usuario  # noqa: E402
from app.routers.auth import limitador_login  # noqa: E402
from app.security import hashear  # noqa: E402
from seed import REGLAS, pdf_desde_texto  # noqa: E402

CONTRASENA = "Prueba-Segura-2026"
_HASH = hashear(CONTRASENA)
EJEMPLOS = Path(__file__).parent.parent / "ejemplos"
TABLAS = ["comentario", "resultado_regla", "clausula", "contrato", "regla", "auditoria", "sesion", "acceso_recurso", "usuario", "despacho"]


def pdf_ejemplo(nombre: str) -> bytes:
    return pdf_desde_texto((EJEMPLOS / f"{nombre}.txt").read_text())


@pytest.fixture(scope="session", autouse=True)
def esquema():
    base = os.path.join(os.path.dirname(__file__), "..")
    cfg = Config(os.path.join(base, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(base, "alembic"))
    cfg.attributes["url"] = os.environ["DATABASE_URL"]
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
async def limpiar(monkeypatch):
    async with engine.begin() as c:
        await c.execute(text("ALTER TABLE auditoria DISABLE TRIGGER USER"))
        await c.execute(text(f"TRUNCATE {', '.join(TABLAS)} CASCADE"))
        await c.execute(text("ALTER TABLE auditoria ENABLE TRIGGER USER"))
    limitador_login.reiniciar()
    correo.BANDEJA.clear()
    monkeypatch.setattr(get_settings(), "ia_proveedor", "reglas")
    yield


@dataclass
class Mundo:
    despacho: Despacho
    abogado: Usuario
    asistente: Usuario
    ajeno: Usuario


@pytest.fixture
async def mundo() -> Mundo:
    async with SessionLocal() as db:
        d1, d2 = Despacho(nombre="Despacho 1"), Despacho(nombre="Despacho ajeno")
        db.add_all([d1, d2])
        await db.flush()
        ab = Usuario(despacho_id=d1.id, nombre_completo="Abogada", correo="ab@x.mx", contrasena_hash=_HASH, rol=Rol.abogado)
        asi = Usuario(despacho_id=d1.id, nombre_completo="Asistente", correo="asi@x.mx", contrasena_hash=_HASH, rol=Rol.asistente)
        aj = Usuario(despacho_id=d2.id, nombre_completo="Ajeno", correo="aj@x.mx", contrasena_hash=_HASH, rol=Rol.abogado)
        db.add_all([ab, asi, aj])
        await db.flush()
        for nombre, desc, verif in REGLAS:
            db.add(Regla(despacho_id=d1.id, nombre=nombre, descripcion=desc, verificacion=verif, creado_por=ab.id))
        await db.commit()
        return Mundo(d1, ab, asi, aj)


async def _cliente_para(correo_: str) -> httpx.AsyncClient:
    c = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test", timeout=60)
    r = await c.post("/api/v1/auth/login", json={"correo": correo_, "contrasena": CONTRASENA})
    assert r.status_code == 200, r.text
    c.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return c


@pytest.fixture
async def anonimo():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as c:
        yield c


@pytest.fixture
async def abogado(mundo):
    c = await _cliente_para("ab@x.mx")
    yield c
    await c.aclose()


@pytest.fixture
async def asistente(mundo):
    c = await _cliente_para("asi@x.mx")
    yield c
    await c.aclose()


@pytest.fixture
async def ajeno(mundo):
    c = await _cliente_para("aj@x.mx")
    yield c
    await c.aclose()


async def subir(c: httpx.AsyncClient, nombre: str = "arrendamiento", cliente: str = "Café La Nogalera", datos: bytes | None = None,
                archivo: str | None = None, **extra) -> httpx.Response:
    return await c.post(
        "/api/v1/contratos",
        files={"archivo": (archivo or f"{nombre}.pdf", datos if datos is not None else pdf_ejemplo(nombre), "application/pdf")},
        data={"cliente": cliente, **extra},
    )
