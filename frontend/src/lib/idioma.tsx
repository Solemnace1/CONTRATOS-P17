/* Idioma de la interfaz (español o inglés).
 *
 * Los textos se escriben en español dentro del código y se traducen con t("…"). El
 * diccionario inglés vive en en.ts; si falta una traducción se muestra el español.
 * La primera vez se usa el idioma del navegador; después, el que elija la persona. */

import { useEffect, useState } from "react";
import { EN } from "./en";

export type Idioma = "es" | "en";
const CLAVE = "contratos-idioma";

function detectar(): Idioma {
  try {
    const guardado = localStorage.getItem(CLAVE);
    if (guardado === "es" || guardado === "en") return guardado;
  } catch {
    /* sin almacenamiento */
  }
  const nav = typeof navigator !== "undefined" ? navigator.language : "es";
  return nav.toLowerCase().startsWith("es") ? "es" : "en";
}

let actual: Idioma = detectar();
const oyentes = new Set<() => void>();
if (typeof document !== "undefined") document.documentElement.lang = actual === "en" ? "en" : "es-MX";

export const idioma = () => actual;
export const locale = () => (actual === "en" ? "en-US" : "es-MX");

export function cambiarIdioma(i: Idioma) {
  actual = i;
  try {
    localStorage.setItem(CLAVE, i);
  } catch {
    /* sin almacenamiento */
  }
  document.documentElement.lang = i === "en" ? "en" : "es-MX";
  oyentes.forEach((f) => f());
}

/** Traduce un texto escrito en español. Las variables van entre llaves: t("Hoy tienes {n}", { n: 2 }). */
export function t(es: string, vars?: Record<string, string | number>): string {
  let s = actual === "en" ? (EN[es] ?? es) : es;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Vuelve a pintar el componente cuando cambia el idioma. */
export function useIdioma() {
  const [, forzar] = useState(0);
  useEffect(() => {
    const f = () => forzar((x) => x + 1);
    oyentes.add(f);
    return () => {
      oyentes.delete(f);
    };
  }, []);
  return { idioma: actual, cambiarIdioma, t };
}

export function SelectorIdioma({ className = "" }: { className?: string }) {
  const { idioma: i } = useIdioma();
  return (
    <div role="group" aria-label={t("Idioma")} className={`inline-flex rounded border border-linea bg-superficie p-0.5 text-sm font-semibold ${className}`}>
      {(["es", "en"] as const).map((x) => (
        <button
          key={x}
          type="button"
          aria-pressed={i === x}
          onClick={() => cambiarIdioma(x)}
          className={`rounded-sm px-2 py-1 ${i === x ? "bg-sello text-white" : "text-tinta-suave hover:bg-papel"}`}
        >
          {x === "es" ? "Español" : "English"}
        </button>
      ))}
    </div>
  );
}
