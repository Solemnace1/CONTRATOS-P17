"""Modelo de datos de Contratos (P17).

Convenciones (las mismas que Expedientes):
- Todo pertenece a un Despacho (`despacho_id`): los datos de un despacho nunca se cruzan.
- `version` = control de concurrencia optimista; `eliminado_en` = borrado lógico.
- Los textos sensibles (contrato completo, cláusulas, comentarios) se guardan cifrados.
"""

import enum
import uuid
from datetime import UTC, date, datetime

from cryptography.fernet import Fernet
from pgvector.sqlalchemy import Vector  # noqa: F401
from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.config import get_settings


def ahora() -> datetime:
    return datetime.now(UTC)


def fernet() -> Fernet:
    return Fernet(get_settings().campo_clave.encode())


class Cifrado(TypeDecorator):
    """Texto cifrado a nivel campo (Fernet)."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None or value == "":
            return None
        return fernet().encrypt(value.encode()).decode()

    def process_result_value(self, value, dialect):
        return None if value is None else fernet().decrypt(value.encode()).decode()


def _enum(e: type[enum.Enum], nombre: str):
    return Enum(e, name=nombre, values_callable=lambda x: [m.value for m in x])


class Base(DeclarativeBase):
    pass


class ConTiempos:
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    creado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora)
    actualizado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, onupdate=ahora)


class DelDespacho(ConTiempos):
    despacho_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("despacho.id"), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    eliminado_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------------------------------------------------------------- catálogos


class Rol(enum.StrEnum):
    abogado = "abogado"
    asistente = "asistente"


class TipoContrato(enum.StrEnum):
    arrendamiento = "arrendamiento"
    servicios = "servicios"
    compraventa = "compraventa"
    laboral = "laboral"
    confidencialidad = "confidencialidad"
    otro = "otro"


class EstadoContrato(enum.StrEnum):
    pendiente = "pendiente"
    en_revision = "en_revision"
    revisado = "revisado"
    firmado = "firmado"


class EtapaProceso(enum.StrEnum):
    """Avance del análisis automático, visible en la barra de progreso."""

    en_cola = "en_cola"
    leyendo = "leyendo"
    ocr = "ocr"
    extrayendo = "extrayendo"
    analizando = "analizando"
    reglas = "reglas"
    listo = "listo"
    error = "error"


class TipoClausula(enum.StrEnum):
    objeto = "objeto"
    plazo = "plazo"
    pago = "pago"
    penalizacion = "penalizacion"
    terminacion = "terminacion"
    confidencialidad = "confidencialidad"
    renovacion = "renovacion"
    no_competencia = "no_competencia"
    otra = "otra"


class Riesgo(enum.StrEnum):
    alto = "alto"
    medio = "medio"
    bajo = "bajo"
    ninguno = "ninguno"


class EstadoRevision(enum.StrEnum):
    pendiente = "pendiente"
    revisada = "revisada"
    con_duda = "con_duda"


class ResultadoReglaEnum(enum.StrEnum):
    cumple = "cumple"
    falla = "falla"
    no_aplica = "no_aplica"


# ---------------------------------------------------------------- tablas


class Despacho(ConTiempos, Base):
    __tablename__ = "despacho"
    nombre: Mapped[str] = mapped_column(String(200))
    zona_horaria: Mapped[str] = mapped_column(String(64), default="America/Chihuahua")


class Usuario(ConTiempos, Base):
    __tablename__ = "usuario"
    despacho_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("despacho.id"), index=True)
    nombre_completo: Mapped[str] = mapped_column(String(200))
    correo: Mapped[str] = mapped_column(String(254), unique=True)
    contrasena_hash: Mapped[str] = mapped_column(String(200))
    rol: Mapped[Rol] = mapped_column(_enum(Rol, "rol"))
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    totp_secreto: Mapped[str | None] = mapped_column(Cifrado)
    totp_activo: Mapped[bool] = mapped_column(Boolean, default=False)
    ultimo_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    intentos_fallidos: Mapped[int] = mapped_column(Integer, default=0)
    bloqueado_hasta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    preferencias_alertas: Mapped[dict] = mapped_column(JSON, default=dict)

    despacho: Mapped[Despacho] = relationship(lazy="joined")


class Sesion(ConTiempos, Base):
    __tablename__ = "sesion"
    usuario_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("usuario.id"), index=True)
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expira_en: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revocada_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reemplazada_por_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    ip: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(300))


class Contrato(DelDespacho, Base):
    __tablename__ = "contrato"
    nombre_archivo: Mapped[str] = mapped_column(String(255))
    clave_archivo: Mapped[str] = mapped_column(String(300))
    sha256: Mapped[str] = mapped_column(String(64))
    tamano_bytes: Mapped[int] = mapped_column(BigInteger)
    paginas: Mapped[int] = mapped_column(Integer, default=0)
    cliente: Mapped[str] = mapped_column(String(200), index=True)
    contraparte: Mapped[str | None] = mapped_column(String(200))
    tipo: Mapped[TipoContrato] = mapped_column(_enum(TipoContrato, "tipo_contrato"), default=TipoContrato.otro)
    fecha_firma: Mapped[date | None] = mapped_column(Date)
    fecha_vencimiento: Mapped[date | None] = mapped_column(Date)
    estado: Mapped[EstadoContrato] = mapped_column(_enum(EstadoContrato, "estado_contrato"), default=EstadoContrato.pendiente)
    etapa: Mapped[EtapaProceso] = mapped_column(_enum(EtapaProceso, "etapa_proceso"), default=EtapaProceso.en_cola)
    progreso: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(500))
    usado_ocr: Mapped[bool] = mapped_column(Boolean, default=False)
    analizado_con: Mapped[str | None] = mapped_column(String(60))  # "claude-…" o "reglas"
    texto: Mapped[str | None] = mapped_column(Cifrado)
    subido_por: Mapped[uuid.UUID] = mapped_column(ForeignKey("usuario.id"))

    clausulas: Mapped[list["Clausula"]] = relationship(
        back_populates="contrato", order_by="Clausula.numero", cascade="all, delete-orphan"
    )


class Clausula(ConTiempos, Base):
    __tablename__ = "clausula"
    __table_args__ = (UniqueConstraint("contrato_id", "numero"),)
    contrato_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("contrato.id", ondelete="CASCADE"), index=True)
    numero: Mapped[int] = mapped_column(Integer)
    titulo: Mapped[str] = mapped_column(String(300))
    texto_original: Mapped[str] = mapped_column(Cifrado)
    resumen: Mapped[str] = mapped_column(Text)
    tipo: Mapped[TipoClausula] = mapped_column(_enum(TipoClausula, "tipo_clausula"))
    riesgo: Mapped[Riesgo] = mapped_column(_enum(Riesgo, "riesgo"), default=Riesgo.ninguno, index=True)
    explicacion_riesgo: Mapped[str | None] = mapped_column(Text)
    cita_riesgo: Mapped[str | None] = mapped_column(Text)
    estado_revision: Mapped[EstadoRevision] = mapped_column(
        _enum(EstadoRevision, "estado_revision"), default=EstadoRevision.pendiente
    )
    revisada_por: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("usuario.id"))
    revisada_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    # Búsqueda: texto plano normalizado (sin datos personales) y vector semántico.
    texto_busqueda: Mapped[str] = mapped_column(Text, default="")
    embedding: Mapped[list[float] | None] = mapped_column(Vector(get_settings().embeddings_dimension))

    contrato: Mapped[Contrato] = relationship(back_populates="clausulas")
    comentarios: Mapped[list["Comentario"]] = relationship(
        order_by="Comentario.creado_en", cascade="all, delete-orphan", lazy="selectin"
    )


class Regla(DelDespacho, Base):
    """Regla del despacho. `verificacion` permite revisarla sin IA (determinista); si no la
    tiene, la evalúa el modelo a partir de la descripción en lenguaje natural."""

    __tablename__ = "regla"
    nombre: Mapped[str] = mapped_column(String(200))
    descripcion: Mapped[str] = mapped_column(Text)
    verificacion: Mapped[dict | None] = mapped_column(JSON)
    activa: Mapped[bool] = mapped_column(Boolean, default=True)
    creado_por: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("usuario.id"))


class ResultadoRegla(ConTiempos, Base):
    __tablename__ = "resultado_regla"
    __table_args__ = (UniqueConstraint("contrato_id", "regla_id"),)
    contrato_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("contrato.id", ondelete="CASCADE"), index=True)
    regla_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("regla.id", ondelete="CASCADE"))
    resultado: Mapped[ResultadoReglaEnum] = mapped_column(_enum(ResultadoReglaEnum, "resultado_regla_enum"))
    evidencia: Mapped[str | None] = mapped_column(Text)
    clausula_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("clausula.id", ondelete="SET NULL"))

    regla: Mapped[Regla] = relationship(lazy="joined")


class Comentario(ConTiempos, Base):
    __tablename__ = "comentario"
    clausula_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("clausula.id", ondelete="CASCADE"), index=True)
    autor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("usuario.id"))
    contenido: Mapped[str] = mapped_column(Cifrado)

    autor: Mapped[Usuario] = relationship(lazy="joined")


class Auditoria(Base):
    """Bitácora de solo inserción (trigger en la BD)."""

    __tablename__ = "auditoria"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    despacho_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("despacho.id"), index=True)
    usuario_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("usuario.id"), index=True)
    accion: Mapped[str] = mapped_column(String(30), index=True)
    entidad: Mapped[str] = mapped_column(String(40))
    entidad_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    expediente_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, index=True)  # aquí: contrato relacionado
    detalle: Mapped[dict] = mapped_column(JSON, default=dict)
    ip: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    creado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=ahora, index=True)


class AccesoRecurso(ConTiempos, Base):
    """Preparado para el rol Cliente (v2): lectura temporal de sus propios contratos."""

    __tablename__ = "acceso_recurso"
    despacho_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("despacho.id"), index=True)
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    cliente: Mapped[str] = mapped_column(String(200))
    permiso: Mapped[str] = mapped_column(String(30), default="ver")
    expira_en: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revocado_en: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
