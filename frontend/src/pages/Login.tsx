import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api, ApiError, ES_DEMO } from "@/api";
import { Boton, Campo, Entrada } from "@/components/ui/basicos";
import { Marca } from "@/components/Marca";
import { CONTRASENA_DEMO } from "@/demo/servidor";
import { useSesion } from "@/lib/sesion";
import { SelectorIdioma, t } from "@/lib/idioma";

export function Login() {
  const { usuario, entrar } = useSesion();
  const ir = useNavigate();
  const [correo, setCorreo] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [codigo, setCodigo] = useState("");
  const [pide2fa, setPide2fa] = useState(false);
  const [recordarme, setRecordarme] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to="/" replace />;

  async function enviar(datos?: { correo: string; contrasena: string }) {
    setError("");
    setEnviando(true);
    try {
      await entrar({ ...(datos ?? { correo, contrasena }), codigo_totp: codigo || undefined, recordarme });
      ir("/", { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.codigo === "requiere_2fa") setPide2fa(true);
      else setError(e instanceof ApiError ? e.message : t("No se pudo iniciar sesión."));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(420px,520px)]">
      <section className="relative hidden overflow-hidden bg-sello text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <span className="sello-hora grid size-14 place-items-center rounded-md text-xl text-white" style={{ transform: "rotate(-2deg)" }}>P17</span>
        <div className="max-w-lg">
          <p className="font-titulo text-[44px] font-bold leading-[1.05] tracking-[-0.02em]">
            {t("Lee el contrato en un minuto, no en una hora.")}
          </p>
          <p className="mt-5 text-lg leading-relaxed text-white/80">
            {t("Sube un PDF y Contratos separa las cláusulas, las resume en lenguaje claro, marca los riesgos y las compara con las reglas de tu despacho. Tú decides; el sistema te dice dónde mirar.")}
          </p>
        </div>
        <p className="text-sm text-white/70">{t("Un producto de")} P17 · Emiliano Rascón</p>
        <div aria-hidden className="pointer-events-none absolute -bottom-10 -right-16 select-none font-titulo text-[260px] font-bold leading-none text-white/[0.06]" style={{ fontVariationSettings: '"wdth" 75' }}>
          §
        </div>
      </section>

      <section className="flex flex-col justify-center px-5 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="flex items-center justify-between gap-3"><Marca /><SelectorIdioma /></div>
          <h1 className="mt-10 font-titulo text-3xl font-bold">{t("Iniciar sesión")}</h1>
          <p className="mt-1 text-mudo">{t("Usa el correo que te dio de alta tu despacho.")}</p>

          {ES_DEMO && (
            <div className="mt-6 rounded-md border border-sello/20 bg-sello-claro p-4">
              <p className="font-semibold text-sello-hondo">{t("Prueba la demo")}</p>
              <p className="mt-1 text-sm text-tinta-suave">{t("Datos ficticios. Entra con un rol para ver qué puede hacer cada uno.")}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Boton tamano="sm" cargando={enviando} onClick={() => enviar({ correo: "abogado@ejemplo.mx", contrasena: CONTRASENA_DEMO })}>{t("Como abogada")}</Boton>
                <Boton tamano="sm" variante="secundario" cargando={enviando} onClick={() => enviar({ correo: "asistente@ejemplo.mx", contrasena: CONTRASENA_DEMO })}>{t("Como asistente")}</Boton>
              </div>
            </div>
          )}

          <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
            <Campo etiqueta={t("Correo")} htmlFor="correo">
              <Entrada id="correo" type="email" autoComplete="username" required value={correo} onChange={(e) => setCorreo(e.target.value)} />
            </Campo>
            <Campo etiqueta={t("Contraseña")} htmlFor="contrasena">
              <Entrada id="contrasena" type="password" autoComplete="current-password" required value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
            </Campo>
            {pide2fa && (
              <Campo etiqueta={t("Código de verificación")} htmlFor="codigo" ayuda={t("Los 6 dígitos de tu app autenticadora.")}>
                <Entrada id="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
              </Campo>
            )}
            <label className="flex items-center gap-2 text-[15px]">
              <input type="checkbox" className="size-4 accent-sello" checked={recordarme} onChange={(e) => setRecordarme(e.target.checked)} />
              {t("Recordarme 30 días en este dispositivo")}
            </label>
            {error && <p role="alert" className="rounded bg-plazo-claro px-3 py-2 text-sm text-plazo">{error}</p>}
            <Boton type="submit" className="w-full" tamano="lg" cargando={enviando}>{t("Iniciar sesión")}</Boton>
          </form>
          <Recuperar />
        </div>
      </section>
    </div>
  );
}

function Recuperar() {
  const [abierto, setAbierto] = useState(false);
  const [correo, setCorreo] = useState("");
  if (!abierto)
    return <button onClick={() => setAbierto(true)} className="mt-4 text-sm font-semibold text-sello hover:underline">{t("Olvidé mi contraseña")}</button>;
  return (
    <form className="mt-5 space-y-2 border-t border-linea pt-5" onSubmit={async (e) => {
      e.preventDefault();
      await api.post("/auth/recuperar", { correo });
      toast.success(t("Si el correo existe, te enviamos un enlace para restablecer la contraseña."));
      setAbierto(false);
    }}>
      <Campo etiqueta={t("Correo de tu cuenta")} htmlFor="rec"><Entrada id="rec" type="email" required value={correo} onChange={(e) => setCorreo(e.target.value)} /></Campo>
      <Boton type="submit" variante="secundario" className="w-full">{t("Enviar enlace")}</Boton>
    </form>
  );
}

export function Restablecer() {
  const [p] = useSearchParams();
  const ir = useNavigate();
  const [nueva, setNueva] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5">
      <Marca />
      <h1 className="mt-8 font-titulo text-2xl font-bold">{t("Nueva contraseña")}</h1>
      <form className="mt-5 space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.post("/auth/restablecer", { token: p.get("token"), nueva });
          toast.success(t("Contraseña actualizada. Inicia sesión."));
          ir("/entrar");
        } catch (e) {
          setError(e instanceof ApiError ? e.message : t("No se pudo restablecer."));
        }
      }}>
        <Campo etiqueta={t("Contraseña nueva")} htmlFor="n" ayuda={t("Al menos 12 caracteres. Evita fechas y nombres.")} error={error}>
          <Entrada id="n" type="password" autoComplete="new-password" minLength={12} required value={nueva} onChange={(e) => setNueva(e.target.value)} />
        </Campo>
        <Boton type="submit" className="w-full">{t("Guardar contraseña")}</Boton>
      </form>
      <Link to="/entrar" className="mt-4 text-sm font-semibold text-sello hover:underline">{t("Volver a iniciar sesión")}</Link>
    </div>
  );
}
