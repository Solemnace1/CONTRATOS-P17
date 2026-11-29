import uuid
from datetime import date, datetime
from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import (
    EstadoContrato,
    EstadoRevision,
    EtapaProceso,
    ResultadoReglaEnum,
    Riesgo,
    Rol,
    TipoClausula,
    TipoContrato,
)

T = TypeVar("T")


class Salida(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Pagina(BaseModel, Generic[T]):
    elementos: list[T]
    total: int
    pagina: int
    limite: int


# ---------------------------------------------------------------- auth / usuarios (comparten forma con Expedientes)


class LoginEntrada(BaseModel):
    correo: EmailStr
    contrasena: str = Field(min_length=1, max_length=200)
    codigo_totp: str | None = Field(default=None, max_length=10)
    recordarme: bool = False


class TokenSalida(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expira_en_segundos: int
    debe_configurar_2fa: bool = False


class UsuarioSalida(Salida):
    id: uuid.UUID
    nombre_completo: str
    correo: str
    rol: Rol
    activo: bool
    totp_activo: bool
    ultimo_login: datetime | None
    preferencias_alertas: dict


class CambioContrasena(BaseModel):
    actual: str
    nueva: str = Field(min_length=12, max_length=200)


class Recuperar(BaseModel):
    correo: EmailStr


class Restablecer(BaseModel):
    token: str
    nueva: str = Field(min_length=12, max_length=200)


class Totp2FAInicio(BaseModel):
    secreto: str
    uri: str


class Totp2FAConfirmar(BaseModel):
    codigo: str = Field(min_length=6, max_length=8)


class PreferenciasEntrada(BaseModel):
    sin_pendientes: bool = True
    plazos_24h: bool = True


class UsuarioEntrada(BaseModel):
    nombre_completo: str = Field(min_length=1, max_length=200)
    correo: EmailStr
    contrasena: str = Field(min_length=12, max_length=200)
    rol: Rol


class UsuarioCambio(BaseModel):
    activo: bool | None = None
    rol: Rol | None = None


class SesionSalida(Salida):
    id: uuid.UUID
    creado_en: datetime
    expira_en: datetime
    ip: str | None
    user_agent: str | None
    actual: bool = False


# ---------------------------------------------------------------- contratos


class ConteoRiesgos(BaseModel):
    alto: int = 0
    medio: int = 0
    bajo: int = 0


class ContratoResumen(Salida):
    id: uuid.UUID
    nombre_archivo: str
    cliente: str
    contraparte: str | None
    tipo: TipoContrato
    fecha_firma: date | None
    fecha_vencimiento: date | None
    estado: EstadoContrato
    etapa: EtapaProceso
    progreso: int
    error: str | None
    paginas: int
    creado_en: datetime
    actualizado_en: datetime
    version: int
    riesgos: ConteoRiesgos = ConteoRiesgos()
    revisadas: int = 0
    total_clausulas: int = 0


class ContratoCambio(BaseModel):
    version: int
    cliente: str | None = Field(default=None, min_length=1, max_length=200)
    contraparte: str | None = Field(default=None, max_length=200)
    tipo: TipoContrato | None = None
    fecha_firma: date | None = None
    fecha_vencimiento: date | None = None
    estado: EstadoContrato | None = None


class AutorMini(Salida):
    id: uuid.UUID
    nombre_completo: str


class ComentarioSalida(Salida):
    id: uuid.UUID
    autor: AutorMini
    contenido: str
    creado_en: datetime


class ComentarioEntrada(BaseModel):
    contenido: str = Field(min_length=1, max_length=5000)


class ClausulaSalida(Salida):
    id: uuid.UUID
    contrato_id: uuid.UUID
    numero: int
    titulo: str
    texto_original: str
    resumen: str
    tipo: TipoClausula
    riesgo: Riesgo
    explicacion_riesgo: str | None
    cita_riesgo: str | None
    estado_revision: EstadoRevision
    revisada_por: uuid.UUID | None
    revisada_en: datetime | None
    version: int
    comentarios: list[ComentarioSalida] = []


class ClausulaCambio(BaseModel):
    version: int
    estado_revision: EstadoRevision


class ResultadoReglaSalida(Salida):
    id: uuid.UUID
    regla_id: uuid.UUID
    nombre: str
    descripcion: str
    resultado: ResultadoReglaEnum
    evidencia: str | None
    clausula_id: uuid.UUID | None


class ContratoDetalle(ContratoResumen):
    usado_ocr: bool
    analizado_con: str | None
    clausulas: list[ClausulaSalida] = []
    reglas: list[ResultadoReglaSalida] = []
    progreso_revision: int = 0


# ---------------------------------------------------------------- reglas


class ReglaEntrada(BaseModel):
    nombre: str = Field(min_length=1, max_length=200)
    descripcion: str = Field(min_length=1, max_length=2000)
    verificacion: dict | None = None
    activa: bool = True


class ReglaCambio(ReglaEntrada):
    version: int


class ReglaSalida(Salida):
    id: uuid.UUID
    nombre: str
    descripcion: str
    verificacion: dict | None
    activa: bool
    version: int
    creado_en: datetime


# ---------------------------------------------------------------- búsqueda, panel


class ResultadoBusqueda(BaseModel):
    contrato_id: uuid.UUID
    contrato: str
    cliente: str
    clausula_id: uuid.UUID
    clausula_numero: int
    clausula_titulo: str
    fragmento: str
    puntaje: float


class Resumen(BaseModel):
    contratos_pendientes: int
    en_proceso: int
    riesgos_altos_semana: int
    revisados_mes: int
    clausulas_por_revisar: int


class ActividadSalida(BaseModel):
    fecha: datetime
    accion: str
    entidad: str
    contrato_id: uuid.UUID | None
    contrato: str | None
    usuario: str | None


class AuditoriaSalida(Salida):
    id: uuid.UUID
    usuario_id: uuid.UUID | None
    accion: str
    entidad: str
    entidad_id: uuid.UUID | None
    expediente_id: uuid.UUID | None
    detalle: dict
    ip: str | None
    creado_en: datetime
