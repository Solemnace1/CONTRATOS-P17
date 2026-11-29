"""Configuración de Contratos P17, leída de variables de entorno (ver .env.example)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    entorno: str = "local"  # local | staging | produccion
    database_url: str = "postgresql+asyncpg://p17:p17@localhost:5432/contratos"

    # Secretos. En producción DEBEN venir del entorno.
    jwt_secreto: str = "cambia-este-secreto-en-produccion-0123456789"
    campo_clave: str = "rAcbmzfzSJKyKo2iqfxZ9IOCoRvXkTMlX5ohi4U08qw="  # Fernet, 32 bytes base64

    access_minutos: int = 15
    refresh_dias: int = 7
    refresh_dias_recordarme: int = 30
    cookie_seguro: bool = True
    cookie_dominio: str | None = None

    frontend_url: str = "http://localhost:5173"
    cors_origenes: str = "http://localhost:5173"

    exigir_2fa_abogado: bool = True
    login_por_minuto_ip: int = 5
    fallos_para_bloqueo: int = 10
    minutos_bloqueo: int = 15

    # Archivos: se guardan cifrados en disco (volumen persistente), con nombre UUID.
    almacenamiento_dir: str = "./data/contratos"
    max_archivo_mb: int = 25

    # IA. "claude" usa la API de Anthropic; "reglas" usa el analizador determinista local
    # (sin red, sin costo; también se usa como respaldo si la API falla).
    ia_proveedor: str = "reglas"
    anthropic_api_key: str = ""
    ia_modelo: str = "claude-sonnet-5-5"
    ia_timeout_s: int = 45
    # Embeddings para búsqueda semántica: "local" (hashing, sin red) o "voyage".
    embeddings_proveedor: str = "local"
    voyage_api_key: str = ""
    embeddings_dimension: int = 256
    # OCR para PDFs escaneados
    ocr_idioma: str = "spa"
    ocr_min_caracteres_pagina: int = 40

    # Correo: consola | smtp | resend
    correo_backend: str = "consola"
    correo_remitente: str = "Expedientes P17 <alertas@ejemplo.mx>"
    resend_api_key: str = ""
    smtp_host: str = ""
    smtp_puerto: int = 587
    smtp_usuario: str = ""
    smtp_contrasena: str = ""

    sentry_dsn: str = ""

    @property
    def es_produccion(self) -> bool:
        return self.entorno == "produccion"


_SECRETOS_DEV = {"cambia-este-secreto-en-produccion-0123456789", "rAcbmzfzSJKyKo2iqfxZ9IOCoRvXkTMlX5ohi4U08qw="}


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    # En producción nunca se arranca con los secretos de desarrollo de este repositorio.
    if s.es_produccion and ({s.jwt_secreto, s.campo_clave} & _SECRETOS_DEV or not s.cookie_seguro):
        raise RuntimeError("Configura JWT_SECRETO, CAMPO_CLAVE y COOKIE_SEGURO=true para producción.")
    return s
