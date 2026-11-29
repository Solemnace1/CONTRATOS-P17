// Todas las fechas se muestran y capturan en la zona del despacho (Chihuahua, UTC-6 sin horario
// de verano desde 2022). La API guarda instantes en UTC. El idioma decide el formato.
import { locale } from "./idioma";

export const ZONA = "America/Chihuahua";
const OFFSET = "-06:00";

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(clave: string, o: Intl.DateTimeFormatOptions) {
  const k = `${locale()}|${clave}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(locale(), { timeZone: ZONA, ...o });
    cache.set(k, f);
  }
  return f;
}
const aFecha = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00${OFFSET}` : iso);

export const hora = (iso: string) => fmt("h", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
export const fecha = (iso: string) => fmt("f", { day: "numeric", month: "short", year: "numeric" }).format(aFecha(iso));
export const fechaCorta = (iso: string) => fmt("fc", { weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
export const diaLargo = (iso: string) => fmt("dl", { weekday: "long", day: "numeric", month: "long" }).format(aFecha(iso));
export const fechaHora = (iso: string) => `${fechaCorta(iso)}, ${hora(iso)}`;

const fIso = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "2026-11-28T09:30" (hora local del despacho) para <input type="datetime-local">. */
export function aInputLocal(iso: string): string {
  const p = Object.fromEntries(fIso.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const h = p.hour === "24" ? "00" : p.hour;
  return `${p.year}-${p.month}-${p.day}T${h}:${p.minute}`;
}

/** Valor de <input type="datetime-local"> (hora del despacho) a ISO con zona. */
export const deInputLocal = (v: string) => `${v}:00${OFFSET}`;

/** Fecha (YYYY-MM-DD) de hoy en la zona del despacho. */
export const hoyLocal = () => aInputLocal(new Date().toISOString()).slice(0, 10);

export function relativo(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const horas = Math.round(ms / 36e5);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  if (Math.abs(horas) < 1) return rtf.format(Math.round(ms / 6e4), "minute");
  if (Math.abs(horas) < 48) return rtf.format(horas, "hour");
  return rtf.format(Math.round(ms / 864e5), "day");
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
