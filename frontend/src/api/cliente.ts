/* Cliente HTTP con renovación automática de sesión.
 *
 * El access token vive solo en memoria (nunca en localStorage). El refresh token va en una
 * cookie httpOnly que el navegador manda solo a /api/v1/auth. Al recargar la página la app
 * llama a /auth/refresh para recuperar la sesión.
 *
 * El "transporte" es intercambiable: en producción es fetch; en la demo de GitHub Pages es un
 * servidor simulado en memoria (src/demo) que responde las mismas rutas. */

import { t } from "@/lib/idioma";
import type { ErrorApi } from "./tipos";

export interface Peticion {
  metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  ruta: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  cuerpo?: unknown;
  /** Avance de la subida (0–100). Solo para cuerpos FormData. */
  progreso?: (pct: number) => void;
}

export interface Respuesta {
  estado: number;
  datos: unknown;
  archivo?: { blob: Blob; nombre: string };
}

export type Transporte = (p: Peticion, token: string | null) => Promise<Respuesta>;

export class ApiError extends Error {
  constructor(
    public estado: number,
    public codigo: string,
    mensaje: string,
    public detalle?: unknown,
  ) {
    super(mensaje);
  }
}

const BASE = `${import.meta.env.VITE_API_URL ?? ""}/api/v1`;

export function construirQuery(q?: Peticion["query"]): string {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Subida con XMLHttpRequest para poder mostrar el avance real de bytes enviados. */
function subirConAvance(url: string, p: Peticion, token: string | null): Promise<Respuesta> {
  return new Promise((resolver) => {
    const x = new XMLHttpRequest();
    x.open(p.metodo, url);
    x.withCredentials = true;
    if (token) x.setRequestHeader("Authorization", `Bearer ${token}`);
    x.upload.onprogress = (e) => e.lengthComputable && p.progreso?.(Math.round((100 * e.loaded) / e.total));
    x.onload = () => {
      let datos: unknown = null;
      try {
        datos = x.responseText ? JSON.parse(x.responseText) : null;
      } catch {
        datos = null;
      }
      resolver({ estado: x.status, datos });
    };
    x.onerror = () => resolver({ estado: 0, datos: { codigo: "sin_conexion", mensaje: "Sin conexión con el servidor. Revisa tu internet." } });
    x.send(p.cuerpo as FormData);
  });
}

export const transporteHttp: Transporte = async (p, token) => {
  if (p.progreso && p.cuerpo instanceof FormData) return subirConAvance(`${BASE}${p.ruta}${construirQuery(p.query)}`, p, token);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (p.cuerpo instanceof FormData) body = p.cuerpo;
  else if (p.cuerpo !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(p.cuerpo);
  }
  let r: Response;
  try {
    r = await fetch(`${BASE}${p.ruta}${construirQuery(p.query)}`, {
      method: p.metodo,
      headers,
      body,
      credentials: "include",
    });
  } catch {
    return { estado: 0, datos: { codigo: "sin_conexion", mensaje: "Sin conexión con el servidor. Revisa tu internet." } };
  }
  const tipo = r.headers.get("content-type") ?? "";
  if (r.status === 204) return { estado: 204, datos: null };
  if (tipo.includes("application/json")) return { estado: r.status, datos: await r.json() };
  const disp = r.headers.get("content-disposition") ?? "";
  const m = /filename\*=UTF-8''([^;]+)|filename="([^"]+)"/.exec(disp);
  const nombre = m ? decodeURIComponent(m[1] ?? m[2]) : "archivo";
  return { estado: r.status, datos: null, archivo: { blob: await r.blob(), nombre } };
};

type Oyente = () => void;

export class Cliente {
  private token: string | null = null;
  private renovando: Promise<boolean> | null = null;
  private alExpirar: Oyente[] = [];

  constructor(private transporte: Transporte) {}

  ponerToken(t: string | null) {
    this.token = t;
  }

  enSesionExpirada(fn: Oyente) {
    this.alExpirar.push(fn);
    return () => {
      this.alExpirar = this.alExpirar.filter((f) => f !== fn);
    };
  }

  async renovar(): Promise<boolean> {
    // Varias peticiones pueden recibir 401 a la vez: una sola renovación para todas.
    this.renovando ??= (async () => {
      const r = await this.transporte({ metodo: "POST", ruta: "/auth/refresh" }, null);
      if (r.estado === 200) {
        this.token = (r.datos as { access_token: string }).access_token;
        return true;
      }
      this.token = null;
      return false;
    })().finally(() => {
      this.renovando = null;
    });
    return this.renovando;
  }

  async pedir<T>(p: Peticion): Promise<Respuesta & { datos: T }> {
    let r = await this.transporte(p, this.token);
    const esAuth = p.ruta.startsWith("/auth/login") || p.ruta.startsWith("/auth/refresh");
    if (r.estado === 401 && !esAuth && this.token) {
      if (await this.renovar()) r = await this.transporte(p, this.token);
      else this.alExpirar.forEach((f) => f());
    }
    if (r.estado >= 400 || r.estado === 0) {
      const e = (r.datos ?? {}) as Partial<ErrorApi>;
      throw new ApiError(r.estado, e.codigo ?? "error", t(e.mensaje ?? "Ocurrió un error inesperado."), e.detalle);
    }
    return r as Respuesta & { datos: T };
  }

  async get<T>(ruta: string, query?: Peticion["query"]) {
    return (await this.pedir<T>({ metodo: "GET", ruta, query })).datos;
  }
  async post<T>(ruta: string, cuerpo?: unknown, progreso?: (pct: number) => void) {
    return (await this.pedir<T>({ metodo: "POST", ruta, cuerpo, progreso })).datos;
  }
  async put<T>(ruta: string, cuerpo?: unknown) {
    return (await this.pedir<T>({ metodo: "PUT", ruta, cuerpo })).datos;
  }
  async patch<T>(ruta: string, cuerpo?: unknown) {
    return (await this.pedir<T>({ metodo: "PATCH", ruta, cuerpo })).datos;
  }
  async delete(ruta: string) {
    await this.pedir({ metodo: "DELETE", ruta });
  }

  /** Descarga un archivo y lo entrega al navegador sin exponer el token en una URL. */
  async descargar(ruta: string, query?: Peticion["query"]) {
    const r = await this.pedir({ metodo: "GET", ruta, query });
    if (!r.archivo) return;
    const url = URL.createObjectURL(r.archivo.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = r.archivo.nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

export const ES_DEMO = import.meta.env.VITE_DEMO === "true";
