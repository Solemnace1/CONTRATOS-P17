import uuid
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import func, select, update

from app import correo
from app.auditoria import registrar
from app.config import get_settings
from app.deps import DB, Actual, ClienteInfo
from app.limites import Limitador
from app.models import Rol, Sesion, Usuario
from app.schemas import (
    CambioContrasena,
    LoginEntrada,
    PreferenciasEntrada,
    Recuperar,
    Restablecer,
    SesionSalida,
    TokenSalida,
    Totp2FAConfirmar,
    Totp2FAInicio,
    UsuarioSalida,
)
from app.security import (
    HASH_FICTICIO,
    crear_access,
    crear_token_recuperacion,
    hash_token,
    hashear,
    huella_valida,
    leer_token,
    nuevo_refresh,
    nuevo_totp,
    uri_totp,
    validar_contrasena,
    verificar,
    verificar_totp,
)

router = APIRouter(prefix="/auth", tags=["auth"])
COOKIE = "p17_refresh"
limitador_login = Limitador(get_settings().login_por_minuto_ip)


def _error(code: int, codigo: str, mensaje: str) -> HTTPException:
    return HTTPException(code, {"codigo": codigo, "mensaje": mensaje})


def _poner_cookie(resp: Response, token: str, expira: datetime) -> None:
    s = get_settings()
    resp.set_cookie(
        COOKIE,
        token,
        expires=expira,
        httponly=True,
        secure=s.cookie_seguro,
        samesite="lax",
        path="/api/v1/auth",
        domain=s.cookie_dominio,
    )


async def _abrir_sesion(db, usuario: Usuario, resp: Response, cli, expira: datetime) -> tuple[TokenSalida, Sesion]:
    token, h = nuevo_refresh()
    sesion = Sesion(usuario_id=usuario.id, refresh_hash=h, expira_en=expira, ip=cli.ip, user_agent=cli.user_agent)
    db.add(sesion)
    await db.flush()
    _poner_cookie(resp, token, expira)
    s = get_settings()
    return TokenSalida(
        access_token=crear_access(usuario.id, usuario.despacho_id, usuario.rol.value, sesion.id),
        expira_en_segundos=s.access_minutos * 60,
        debe_configurar_2fa=s.exigir_2fa_abogado and usuario.rol == Rol.abogado and not usuario.totp_activo,
    ), sesion


async def _fallo(db, usuario: Usuario, cli, motivo: str) -> None:
    s = get_settings()
    usuario.intentos_fallidos += 1
    if usuario.intentos_fallidos >= s.fallos_para_bloqueo:
        usuario.bloqueado_hasta = datetime.now(UTC) + timedelta(minutes=s.minutos_bloqueo)
        usuario.intentos_fallidos = 0
        try:
            await correo.enviar(
                usuario.correo,
                "Expedientes P17: tu cuenta se bloqueó temporalmente",
                f"<p>Detectamos {s.fallos_para_bloqueo} intentos fallidos de acceso. Tu cuenta quedó "
                f"bloqueada {s.minutos_bloqueo} minutos. Si no fuiste tú, cambia tu contraseña.</p>",
            )
        except correo.ErrorCorreo:
            pass
    registrar(db, usuario, "login_fallido", "usuario", usuario.id, detalle={"motivo": motivo}, cliente=cli)
    await db.commit()


@router.post("/login", response_model=TokenSalida)
async def login(datos: LoginEntrada, db: DB, resp: Response, cli: ClienteInfo):
    if not limitador_login.permitir(cli.ip or "?"):
        raise _error(429, "demasiados_intentos", "Demasiados intentos. Espera un minuto.")
    usuario = (
        await db.execute(select(Usuario).where(func.lower(Usuario.correo) == datos.correo.lower()))
    ).scalar_one_or_none()
    credenciales = _error(401, "credenciales_invalidas", "Correo o contraseña incorrectos.")
    if usuario is None or not usuario.activo:
        verificar(datos.contrasena, HASH_FICTICIO)  # mismo tiempo de respuesta
        raise credenciales
    ahora = datetime.now(UTC)
    if usuario.bloqueado_hasta and usuario.bloqueado_hasta > ahora:
        raise _error(423, "cuenta_bloqueada", "Cuenta bloqueada temporalmente. Intenta más tarde.")
    if not verificar(datos.contrasena, usuario.contrasena_hash):
        await _fallo(db, usuario, cli, "contrasena")
        raise credenciales
    if usuario.totp_activo:
        if not datos.codigo_totp:
            raise _error(401, "requiere_2fa", "Ingresa el código de tu app autenticadora.")
        if not verificar_totp(usuario.totp_secreto or "", datos.codigo_totp):
            await _fallo(db, usuario, cli, "totp")
            raise _error(401, "codigo_2fa_invalido", "El código de verificación no es válido.")
    usuario.intentos_fallidos = 0
    usuario.bloqueado_hasta = None
    usuario.ultimo_login = ahora
    s = get_settings()
    dias = s.refresh_dias_recordarme if datos.recordarme else s.refresh_dias
    salida, _ = await _abrir_sesion(db, usuario, resp, cli, ahora + timedelta(days=dias))
    registrar(db, usuario, "login", "usuario", usuario.id, cliente=cli)
    await db.commit()
    return salida


@router.post("/refresh", response_model=TokenSalida)
async def refresh(request: Request, db: DB, resp: Response, cli: ClienteInfo):
    token = request.cookies.get(COOKIE)
    if not token:
        raise _error(401, "no_autenticado", "No hay sesión.")
    sesion = (await db.execute(select(Sesion).where(Sesion.refresh_hash == hash_token(token)))).scalar_one_or_none()
    if sesion is None:
        raise _error(401, "no_autenticado", "Sesión inválida.")
    usuario = await db.get(Usuario, sesion.usuario_id)
    ahora = datetime.now(UTC)
    if sesion.reemplazada_por_id is not None or sesion.revocada_en is not None:
        # Un refresh ya usado volvió a aparecer: posible robo. Se cierran todas las sesiones.
        if sesion.reemplazada_por_id is not None:
            await db.execute(
                update(Sesion)
                .where(Sesion.usuario_id == sesion.usuario_id, Sesion.revocada_en.is_(None))
                .values(revocada_en=ahora)
            )
            registrar(db, usuario, "reuso_refresh", "sesion", sesion.id, cliente=cli)
            await db.commit()
        raise _error(401, "no_autenticado", "Sesión inválida.")
    if sesion.expira_en <= ahora or usuario is None or not usuario.activo:
        raise _error(401, "no_autenticado", "La sesión expiró.")
    salida, nueva = await _abrir_sesion(db, usuario, resp, cli, sesion.expira_en)
    sesion.revocada_en = ahora
    sesion.reemplazada_por_id = nueva.id
    await db.commit()
    return salida


@router.post("/logout", status_code=204)
async def logout(usuario: Actual, db: DB, resp: Response, cli: ClienteInfo):
    sesion = await db.get(Sesion, usuario.sesion_id)  # type: ignore[attr-defined]
    if sesion:
        sesion.revocada_en = datetime.now(UTC)
    registrar(db, usuario, "logout", "usuario", usuario.id, cliente=cli)
    await db.commit()
    resp.delete_cookie(COOKIE, path="/api/v1/auth", domain=get_settings().cookie_dominio)


@router.post("/logout-todas", status_code=204)
async def logout_todas(usuario: Actual, db: DB, resp: Response, cli: ClienteInfo):
    await db.execute(
        update(Sesion)
        .where(Sesion.usuario_id == usuario.id, Sesion.revocada_en.is_(None))
        .values(revocada_en=datetime.now(UTC))
    )
    registrar(db, usuario, "logout", "usuario", usuario.id, detalle={"todas": True}, cliente=cli)
    await db.commit()
    resp.delete_cookie(COOKIE, path="/api/v1/auth", domain=get_settings().cookie_dominio)


@router.get("/me", response_model=UsuarioSalida)
async def me(usuario: Actual):
    return usuario


@router.put("/me/preferencias", response_model=UsuarioSalida)
async def preferencias(datos: PreferenciasEntrada, usuario: Actual, db: DB):
    usuario.preferencias_alertas = datos.model_dump()
    await db.commit()
    return usuario


@router.put("/me/contrasena", status_code=204)
async def cambiar_contrasena(datos: CambioContrasena, usuario: Actual, db: DB, cli: ClienteInfo):
    if not verificar(datos.actual, usuario.contrasena_hash):
        raise _error(400, "contrasena_incorrecta", "La contraseña actual no es correcta.")
    if err := validar_contrasena(datos.nueva):
        raise _error(422, "contrasena_debil", err)
    usuario.contrasena_hash = hashear(datos.nueva)
    # Se cierran las demás sesiones; la actual sigue viva.
    await db.execute(
        update(Sesion)
        .where(
            Sesion.usuario_id == usuario.id,
            Sesion.revocada_en.is_(None),
            Sesion.id != usuario.sesion_id,  # type: ignore[attr-defined]
        )
        .values(revocada_en=datetime.now(UTC))
    )
    registrar(db, usuario, "editar", "usuario", usuario.id, detalle={"campo": "contrasena"}, cliente=cli)
    await db.commit()


@router.post("/me/2fa", response_model=Totp2FAInicio)
async def iniciar_2fa(usuario: Actual, db: DB):
    secreto = nuevo_totp()
    usuario.totp_secreto = secreto
    usuario.totp_activo = False
    await db.commit()
    return Totp2FAInicio(secreto=secreto, uri=uri_totp(secreto, usuario.correo))


@router.post("/me/2fa/confirmar", response_model=UsuarioSalida)
async def confirmar_2fa(datos: Totp2FAConfirmar, usuario: Actual, db: DB, cli: ClienteInfo):
    if not usuario.totp_secreto or not verificar_totp(usuario.totp_secreto, datos.codigo):
        raise _error(400, "codigo_2fa_invalido", "El código no es válido. Revisa la hora de tu teléfono.")
    usuario.totp_activo = True
    registrar(db, usuario, "editar", "usuario", usuario.id, detalle={"campo": "2fa", "activo": True}, cliente=cli)
    await db.commit()
    return usuario


@router.get("/sesiones", response_model=list[SesionSalida])
async def sesiones(usuario: Actual, db: DB):
    filas = (
        await db.execute(
            select(Sesion)
            .where(
                Sesion.usuario_id == usuario.id,
                Sesion.revocada_en.is_(None),
                Sesion.expira_en > datetime.now(UTC),
            )
            .order_by(Sesion.creado_en.desc())
        )
    ).scalars()
    return [
        SesionSalida.model_validate(s).model_copy(update={"actual": s.id == usuario.sesion_id})  # type: ignore[attr-defined]
        for s in filas
    ]


@router.delete("/sesiones/{sesion_id}", status_code=204)
async def cerrar_sesion(sesion_id: uuid.UUID, usuario: Actual, db: DB):
    sesion = await db.get(Sesion, sesion_id)
    if sesion is None or sesion.usuario_id != usuario.id:
        raise _error(404, "no_encontrado", "No encontrado.")
    sesion.revocada_en = datetime.now(UTC)
    await db.commit()


@router.post("/recuperar", status_code=202)
async def recuperar(datos: Recuperar, db: DB, cli: ClienteInfo):
    # Siempre responde 202 para no revelar qué correos existen.
    if not limitador_login.permitir(f"rec:{cli.ip}"):
        return
    usuario = (
        await db.execute(select(Usuario).where(func.lower(Usuario.correo) == datos.correo.lower()))
    ).scalar_one_or_none()
    if usuario and usuario.activo:
        token = crear_token_recuperacion(usuario.id, usuario.contrasena_hash)
        enlace = f"{get_settings().frontend_url}/restablecer?token={token}"
        try:
            await correo.enviar(
                usuario.correo,
                "Expedientes P17: restablecer contraseña",
                f'<p>Para restablecer tu contraseña entra aquí (válido 30 minutos):</p><p><a href="{enlace}">'
                "Restablecer contraseña</a></p><p>Si no lo pediste, ignora este correo.</p>",
            )
        except correo.ErrorCorreo:
            pass


@router.post("/restablecer", status_code=204)
async def restablecer(datos: Restablecer, db: DB, cli: ClienteInfo):
    invalido = _error(400, "token_invalido", "El enlace no es válido o ya expiró.")
    try:
        info = leer_token(datos.token, "recuperar")
    except jwt.PyJWTError:
        raise invalido from None
    usuario = await db.get(Usuario, uuid.UUID(info["sub"]))
    if usuario is None or not huella_valida(info, usuario.contrasena_hash):
        raise invalido
    if err := validar_contrasena(datos.nueva):
        raise _error(422, "contrasena_debil", err)
    usuario.contrasena_hash = hashear(datos.nueva)
    usuario.bloqueado_hasta = None
    usuario.intentos_fallidos = 0
    await db.execute(
        update(Sesion)
        .where(Sesion.usuario_id == usuario.id, Sesion.revocada_en.is_(None))
        .values(revocada_en=datetime.now(UTC))
    )
    registrar(db, usuario, "editar", "usuario", usuario.id, detalle={"campo": "contrasena", "via": "recuperacion"},
              cliente=cli)
    await db.commit()
