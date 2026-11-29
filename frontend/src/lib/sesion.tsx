import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import type { Token, Usuario } from "@/api/tipos";

// Espejo de la matriz de permisos del backend (app/permisos.py). Solo oculta botones: la
// autorización real la decide siempre el servidor.
const SOLO_ABOGADO = new Set([
  "contrato:eliminar",
  "regla:administrar",
  "reporte:exportar",
  "usuario:administrar",
  "auditoria:ver",
  "datos_cliente:administrar",
]);

interface Contexto {
  usuario: Usuario | null;
  cargando: boolean;
  debeConfigurar2fa: boolean;
  entrar: (datos: { correo: string; contrasena: string; codigo_totp?: string; recordarme?: boolean }) => Promise<void>;
  salir: () => Promise<void>;
  refrescar: () => Promise<void>;
  puede: (accion: string) => boolean;
}

const Ctx = createContext<Contexto | null>(null);

export function ProveedorSesion({ children }: { children: React.ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);
  const [debeConfigurar2fa, setDebe] = useState(false);
  const qc = useQueryClient();

  const refrescar = useCallback(async () => {
    setUsuario(await api.get<Usuario>("/auth/me"));
  }, []);

  useEffect(() => {
    // Al abrir la app se intenta recuperar la sesión con la cookie de refresh.
    (async () => {
      try {
        if (await api.renovar()) await refrescar();
      } catch {
        setUsuario(null);
      } finally {
        setCargando(false);
      }
    })();
    return api.enSesionExpirada(() => {
      setUsuario(null);
      qc.clear();
    });
  }, [refrescar, qc]);

  const entrar: Contexto["entrar"] = useCallback(
    async (datos) => {
      const t = await api.post<Token>("/auth/login", datos);
      api.ponerToken(t.access_token);
      setDebe(t.debe_configurar_2fa);
      await refrescar();
    },
    [refrescar],
  );

  const salir = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      api.ponerToken(null);
      setUsuario(null);
      qc.clear();
    }
  }, [qc]);

  const puede = useCallback(
    (accion: string) => !!usuario && (usuario.rol === "abogado" || !SOLO_ABOGADO.has(accion)),
    [usuario],
  );

  const valor = useMemo(
    () => ({ usuario, cargando, debeConfigurar2fa: debeConfigurar2fa && !usuario?.totp_activo, entrar, salir, refrescar, puede }),
    [usuario, cargando, debeConfigurar2fa, entrar, salir, refrescar, puede],
  );
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useSesion() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSesion fuera de ProveedorSesion");
  return c;
}
