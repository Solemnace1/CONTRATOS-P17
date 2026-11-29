import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.analisis.proceso import retomar_pendientes
from app.config import get_settings
from app.db import SessionLocal
from app.routers import auth, contratos, panel, reglas, usuarios

s = get_settings()
logging.basicConfig(level=logging.INFO, format='{"t":"%(asctime)s","nivel":"%(levelname)s","log":"%(name)s","msg":"%(message)s"}')

if s.sentry_dsn:
    import sentry_sdk

    sentry_sdk.init(dsn=s.sentry_dsn, environment=s.entorno, send_default_pii=False, traces_sample_rate=0.1)


@asynccontextmanager
async def ciclo(_: FastAPI):
    if s.entorno != "test":
        await retomar_pendientes()
    yield


app = FastAPI(
    title="Contratos P17 API",
    version="1.0.0",
    description="Revisión de contratos asistida por IA.",
    docs_url=None if s.es_produccion else "/docs",
    redoc_url=None,
    openapi_url=None if s.es_produccion else "/openapi.json",
    lifespan=ciclo,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in s.cors_origenes.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def cabeceras_seguridad(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    if s.es_produccion:
        resp.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    return resp


@app.exception_handler(HTTPException)
async def error_http(_: Request, exc: HTTPException):
    det = exc.detail if isinstance(exc.detail, dict) else {"codigo": "error", "mensaje": str(exc.detail)}
    det.setdefault("detalle", None)
    return JSONResponse(det, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def error_validacion(_: Request, exc: RequestValidationError):
    errores = [{"campo": ".".join(str(x) for x in e["loc"][1:]), "mensaje": e["msg"].removeprefix("Value error, ")} for e in exc.errors()]
    return JSONResponse({"codigo": "validacion", "mensaje": errores[0]["mensaje"] if errores else "Datos inválidos.", "detalle": errores},
                        status_code=422)


for r in (auth, usuarios, contratos, reglas, panel):
    app.include_router(r.router, prefix="/api/v1")


@app.get("/api/v1/salud", tags=["salud"])
async def salud():
    async with SessionLocal() as db:
        await db.execute(text("select 1"))
    return {"estado": "ok", "version": app.version, "ia": s.ia_proveedor}
