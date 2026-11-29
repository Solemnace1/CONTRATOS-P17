/* Analizador determinista de contratos: versión TypeScript de
 * backend/app/analisis/reglas_texto.py y reglas_despacho.py. La demo lo usa para analizar en
 * el navegador cualquier PDF que subas, sin servidor. Si cambias una regla aquí, cámbiala
 * también en Python (y viceversa); las pruebas de ambos lados usan los mismos contratos. */

import type { Riesgo, TipoClausula, TipoContrato, Verificacion } from "@/api/tipos";

const ORDINALES = [
  "primera", "segunda", "tercera", "cuarta", "quinta", "sexta", "septima", "octava", "novena", "decima",
  "decima primera", "decima segunda", "decima tercera", "decima cuarta", "decima quinta", "decima sexta",
  "decima septima", "decima octava", "decima novena", "vigesima", "vigesima primera", "vigesima segunda",
  "vigesima tercera", "vigesima cuarta", "vigesima quinta",
];
const VOCAL: Record<string, string> = { a: "[aá]", e: "[eé]", i: "[ií]", o: "[oó]", u: "[uú]" };
const flexible = (p: string) => [...p].map((c) => VOCAL[c] ?? c).join("").replace(/ /g, "[\\s-]*");
const ORD = [...ORDINALES].sort((a, b) => b.length - a.length).map(flexible).join("|");
const ENCABEZADO = new RegExp(`^[ \\t]*(?:cl[aá]usula\\s+)?(${ORD}|\\d{1,2})[ \\t]*(?:[.:)\\-–—]+)[ \\t]*(.*)$`, "gim");

export const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const normalizar = (s: string) => sinAcentos(s).toLowerCase().replace(/\s+/g, " ").trim();

export interface ClausulaCruda {
  numero: number;
  titulo: string;
  texto: string;
}
export interface ClausulaAnalizada extends ClausulaCruda {
  tipo: TipoClausula;
  resumen: string;
  riesgo: Riesgo;
  explicacion: string | null;
  cita: string | null;
}
export interface Metadatos {
  tipo: TipoContrato;
  partes: string[];
  fechaFirma: string | null;
  mesesVigencia: number | null;
}

// ------------------------------------------------------------------ 1. segmentación

function tituloDesdeTexto(texto: string) {
  const p = texto.replace(/\s+/g, " ").trim().split(" ");
  return p.slice(0, 6).join(" ").replace(/[,.;:]+$/, "") + (p.length > 6 ? "…" : "");
}

function tituloYCuerpo(resto: string): [string, string] {
  const m = /^([A-ZÁÉÍÓÚÑ0-9 ,/()-]{3,80})[.:\-–]+\s*(.*)$/s.exec(resto);
  if (m && m[1].trim() && m[1].toUpperCase() === m[1]) {
    const t = m[1].trim().toLowerCase();
    return [t.charAt(0).toUpperCase() + t.slice(1), m[2]];
  }
  return [tituloDesdeTexto(resto), resto];
}

export function segmentar(texto: string): ClausulaCruda[] {
  texto = texto.replace(/\r/g, "");
  const m = /^\s*c\s*l\s*[aá]\s*u\s*s\s*u\s*l\s*a\s*s\s*:?\s*$/im.exec(texto);
  const cuerpo = m ? texto.slice(m.index + m[0].length) : texto;
  const marcas = [...cuerpo.matchAll(ENCABEZADO)].filter((x) => {
    if (/^\d+$/.test(x[1])) {
      const resto = x[2].trim();
      return !!resto && resto[0] === resto[0].toUpperCase() && resto[0] !== resto[0].toLowerCase();
    }
    return true;
  });
  const salida: ClausulaCruda[] = [];
  marcas.forEach((x, i) => {
    const ini = x.index!;
    const fin = i + 1 < marcas.length ? marcas[i + 1].index! : cuerpo.length;
    let bloque = cuerpo.slice(ini, fin);
    bloque = bloque.split(/\n\s*(?:le[ií]do que fue|firman? (?:de conformidad|al calce)|_{5,})/i)[0];
    const [titulo, inicio] = tituloYCuerpo(x[2].trim());
    const textoC = `${inicio} ${bloque.slice(x[0].length)}`.replace(/\s+/g, " ").trim();
    if (textoC.length < 15) return;
    salida.push({ numero: salida.length + 1, titulo, texto: textoC });
  });
  if (!salida.length) {
    cuerpo
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p.length > 60)
      .forEach((p) => salida.push({ numero: salida.length + 1, titulo: tituloDesdeTexto(p), texto: p }));
  }
  return salida;
}

// ------------------------------------------------------------------ 2. clasificación

const TIPOS: [TipoClausula, string][] = [
  ["no_competencia", "no compet|competencia desleal|abstendr[aá] de .{0,60}(competen|similar)|no podr[aá] .{0,80}(competidor|giro similar|actividad similar)"],
  ["renovacion", "renovar|renovaci[oó]n|prorrog|pr[oó]rroga"],
  ["penalizacion", "pena convencional|penalizaci[oó]n|\\bmulta|indemnizaci[oó]n|da[nñ]os y perjuicios"],
  ["terminacion", "rescisi[oó]n|rescindir|terminaci[oó]n|dar por terminad|podr[aá] terminar|terminar el presente"],
  ["confidencialidad", "confidencial|secreto|informaci[oó]n reservada"],
  ["pago", "\\bpago|precio|renta|contraprestaci[oó]n|honorarios|salario|\\$\\s?\\d|pesos"],
  ["plazo", "vigencia|plazo|duraci[oó]n|a partir de la fecha"],
  ["objeto", "\\bobjeto\\b|se obliga a (prestar|entregar|vender|arrendar)|da en arrendamiento|enajena|transmite la propiedad"],
];

export function clasificar(titulo: string, texto: string): TipoClausula {
  const t = normalizar(titulo);
  const x = normalizar(texto);
  for (const [tipo, p] of TIPOS) if (new RegExp(sinAcentos(p)).test(t)) return tipo;
  for (const [tipo, p] of TIPOS) if (new RegExp(sinAcentos(p)).test(x)) return tipo;
  return "otra";
}

// ------------------------------------------------------------------ 3. riesgos

const NUM: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  quince: 15, veinte: 20, treinta: 30, sesenta: 60, noventa: 90,
};

export function dias(texto: string): number[] {
  const n = normalizar(texto);
  const a = [...n.matchAll(/(\d{1,3})\s*(?:\([a-z ]+\))?\s*dias/g)].map((m) => Number(m[1]));
  const b = [...n.matchAll(new RegExp(`\\b(${Object.keys(NUM).join("|")})\\s+dias`, "g"))].map((m) => NUM[m[1]]);
  return [...a, ...b];
}

export function porcentajes(texto: string): number[] {
  return [...normalizar(texto).matchAll(/(\d{1,3}(?:[.,]\d+)?)\s*(?:%|por ciento)/g)].map((m) => Number(m[1].replace(",", ".")));
}

function cita(texto: string, patron: RegExp): string {
  const frases = texto.split(/(?<=[.;])\s+/);
  for (const f of frases) if (patron.test(normalizar(f))) return f.trim().slice(0, 400);
  return frases[0].trim().slice(0, 400);
}

const fmt = (n: number) => String(Number(n.toFixed(2)));

export function evaluarRiesgo(tipo: TipoClausula, texto: string, tipoContrato = "otro"): [Riesgo, string | null, string | null] {
  const n = normalizar(texto);
  const h: [number, Riesgo, string, RegExp][] = [];

  if (/no compet|abstendr[a] de .{0,60}(competen|similar)|no podra .{0,80}(competidor|giro similar|actividad similar)/.test(n)) {
    let exp = "Prohíbe trabajar o hacer negocios con la competencia.";
    if (tipoContrato === "laboral")
      exp += " En un contrato de trabajo esta prohibición suele ser inválida porque limita la libertad de trabajo (art. 5 constitucional).";
    h.push([3, "alto", exp, /compet|similar/]);
  }
  if (/(renovar|prorrog|prorroga).{0,80}automatic|automatic.{0,80}(renov|prorrog)/.test(n)) {
    const av = dias(texto);
    if (!av.length) h.push([3, "alto", "Se renueva sola y no fija un plazo para avisar que no se quiere renovar. Pide al menos 30 días de aviso.", /automatic/]);
    else if (Math.min(...av) < 30)
      h.push([3, "alto", `Se renueva sola si nadie avisa con ${Math.min(...av)} días de anticipación: es poco tiempo y es fácil que se pase. Pide al menos 30 días o anota la fecha.`, /automatic/]);
    else h.push([2, "medio", `Se renueva automáticamente salvo aviso con ${Math.min(...av)} días de anticipación. Anota la fecha para no quedar atado otro periodo.`, /automatic/]);
  }
  if (/pena convencional|penalizacion|\bmulta|por cada dia de retraso/.test(n)) {
    const p = porcentajes(texto);
    if (/por cada dia/.test(n)) h.push([3, "alto", "Cobra una penalización por cada día de retraso, sin tope. El monto puede crecer sin límite.", /por cada dia/]);
    else if (p.length && Math.max(...p) >= 20)
      h.push([3, "alto", `La penalización es del ${fmt(Math.max(...p))} %, un monto alto. Revisa si es proporcional al daño real.`, /%|por ciento/]);
    else h.push([2, "medio", "Hay una penalización por incumplimiento. Verifica el monto y a quién se le aplica.", /pena|penalizacion|multa/]);
  }
  if (/intereses? moratorios?/.test(n)) {
    const p = porcentajes(texto);
    if (p.length && Math.max(...p) > 3 && n.includes("mensual"))
      h.push([3, "alto", `Intereses moratorios del ${fmt(Math.max(...p))} % mensual: muy por encima de lo usual y podrían considerarse usura.`, /moratori/]);
  }
  if (/responsabilidad (?:sera )?ilimitada|de manera ilimitada|renuncia a (?:cualquier|toda) (?:accion|reclamacion)/.test(n))
    h.push([3, "alto", "Una de las partes asume responsabilidad sin límite o renuncia a reclamar. Conviene ponerle tope.", /ilimitad|renuncia/]);
  if (tipo === "terminacion" && /(sin responsabilidad|sin necesidad de declaracion judicial|en cualquier momento)/.test(n) && !/ambas partes|cualquiera de las partes/.test(n))
    h.push([2, "medio", "Solo una de las partes puede terminar el contrato en cualquier momento. Revisa si tu cliente también puede.", /cualquier momento|sin responsabilidad/]);
  const cortos = dias(texto).filter((d) => d <= 5);
  if (cortos.length && ["pago", "plazo", "terminacion", "otra", "objeto"].includes(tipo))
    h.push([2, "medio", `Da solo ${Math.min(...cortos)} día(s) para cumplir o responder. Es un plazo muy corto en la práctica.`, /dias/]);
  if (tipo === "confidencialidad" && /indefinid|perpetu|sin limite de tiempo/.test(n))
    h.push([1, "bajo", "La confidencialidad no tiene fecha de fin. Es común, pero confirma que tu cliente pueda cumplirla.", /indefinid|perpetu|sin limite/]);
  if (/renuncia(?:n)? (?:expresamente )?al fuero|tribunales de (?!la ciudad de chihuahua)/.test(n))
    h.push([1, "bajo", "Fija los tribunales que resolverán un conflicto. Revisa que no le quede lejos a tu cliente.", /fuero|tribunales/]);

  if (!h.length) return ["ninguno", null, null];
  h.sort((a, b) => b[0] - a[0]);
  const [, nivel, exp, pat] = h[0];
  return [nivel, [exp, ...h.slice(1, 3).map((x) => x[2])].join(" "), cita(texto, pat)];
}

// ------------------------------------------------------------------ 4. resumen

const RELLENO = /^(las partes (convienen|acuerdan|pactan) (en )?(que )?|ambas partes (convienen|acuerdan) (en )?(que )?|para efectos del presente contrato,? |en virtud de lo anterior,? )/i;

export function resumir(tipo: TipoClausula, texto: string): string {
  const montos = texto.match(/\$\s?[\d,]+(?:\.\d{2})?/g) ?? [];
  const meses = [...texto.matchAll(/(\d{1,2})\s*\(?[a-zA-Záéíóú ]*\)?\s*meses/g)].map((m) => m[1]);
  const d = dias(texto);
  const p = porcentajes(texto);
  if (tipo === "pago" && montos.length) {
    const periodo = /mensual|cada mes/i.test(texto) ? " mensuales" : "";
    return `Pago de ${montos[0]}${periodo}` + (d.length ? `; vence a los ${Math.min(...d)} días.` : ".");
  }
  if (tipo === "plazo" && meses.length) return `Vigencia de ${meses[0]} meses.`;
  if (tipo === "penalizacion") {
    if (p.length) return `Penalización del ${fmt(Math.max(...p))} % por incumplimiento.`;
    if (montos.length) return `Penalización de ${montos[0]} por incumplimiento.`;
  }
  if (tipo === "renovacion")
    return "Se renueva automáticamente" + (d.length ? ` salvo aviso con ${Math.min(...d)} días de anticipación.` : " sin plazo de aviso claro.");
  if (tipo === "no_competencia") return "Prohíbe trabajar para la competencia o en actividades similares.";
  if (tipo === "confidencialidad") return "Obliga a guardar en secreto la información del otro" + (/indefinid|perpetu/i.test(texto) ? " sin fecha de fin." : ".");
  let frase = texto.trim().split(/(?<=[.;])\s+/)[0].replace(RELLENO, "").trim();
  const pal = frase.split(/\s+/);
  frase = pal.slice(0, 28).join(" ") + (pal.length > 28 ? "…" : "");
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

// ------------------------------------------------------------------ metadatos

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const VARIANTES: Record<string, string> = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };

/** Recupera del texto original (con acentos y ñ) un fragmento que se encontró en el texto normalizado. */
export function original(texto: string, normal: string): string {
  const patron = [...normal].map((c) => (c === " " ? "\\s+" : VARIANTES[c] ?? c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
  return new RegExp(patron, "i").exec(texto)?.[0].replace(/\s+/g, " ") ?? normal;
}

/** De las dos partes del contrato, la que no es el cliente; null si no se puede saber. */
export function contraparte(partes: string[], cliente: string): string | null {
  if (partes.length !== 2) return null;
  const c = normalizar(cliente);
  const i = partes.findIndex((p) => {
    const q = normalizar(p).replace(/,? s\.? ?a\.?( de c\.? ?v\.?)?$/, "");
    return q.includes(c) || c.includes(q) || q.split(" ").slice(0, 2).join(" ") === c.split(" ").slice(0, 2).join(" ");
  });
  if (i < 0) return null;
  return partes[1 - i].toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y)\b/g, (x) => x.toLowerCase()).replace(/\bS\.a\./gi, "S.A.").replace(/\bC\.v\./gi, "C.V.");
}

export function metadatos(texto: string): Metadatos {
  const n = normalizar(texto.slice(0, 3000));
  const md: Metadatos = { tipo: "otro", partes: [], fechaFirma: null, mesesVigencia: null };
  const tipos: [TipoContrato, RegExp][] = [
    ["arrendamiento", /contrato de arrendamiento/], ["servicios", /prestacion de servicios/], ["compraventa", /contrato de compraventa|compra ?venta/],
    ["laboral", /contrato individual de trabajo|relacion de trabajo|contrato de trabajo/], ["confidencialidad", /confidencialidad|no divulgacion/],
  ];
  md.tipo = tipos.find(([, r]) => r.test(n))?.[0] ?? "otro";
  md.partes = [...n.matchAll(/(?:por una parte|y por la otra|por otra parte)[, ]+(?:la empresa |el senor |la senora |el c\. |la c\. )?([a-z0-9 .,&]{3,80}?)(?:,| a quien| en lo sucesivo| representad)/g)]
    .map((m) => original(texto, m[1].replace(/^[ ,.]+|[ ,.]+$/g, "")).toUpperCase())
    .slice(0, 2);
  const fechas = [...sinAcentos(texto.toLowerCase()).matchAll(new RegExp(`(\\d{1,2}) (?:dias )?(?:del mes )?de (${MESES.join("|")}) (?:del ano |de )?(\\d{4})`, "g"))];
  const f = fechas.at(-1);
  if (f) md.fechaFirma = `${f[3]}-${String(MESES.indexOf(f[2]) + 1).padStart(2, "0")}-${f[1].padStart(2, "0")}`;
  const v = /vigencia de (\d{1,2})\s*\(?[a-z ]*\)?\s*meses/.exec(n) ?? /(\d{1,2})\s*\(?[a-z ]*\)?\s*meses/.exec(n);
  if (v) md.mesesVigencia = Number(v[1]);
  return md;
}

export function analizar(texto: string, tipoContrato?: TipoContrato): { md: Metadatos; clausulas: ClausulaAnalizada[] } {
  const md = metadatos(texto);
  const tc = tipoContrato && tipoContrato !== "otro" ? tipoContrato : md.tipo;
  const clausulas = segmentar(texto).map((c) => {
    const tipo = clasificar(c.titulo, c.texto);
    const [riesgo, explicacion, citaR] = evaluarRiesgo(tipo, c.texto, tc);
    return { ...c, tipo, resumen: resumir(tipo, c.texto), riesgo, explicacion, cita: citaR };
  });
  return { md, clausulas };
}

// ------------------------------------------------------------------ reglas del despacho

export interface Evaluacion {
  resultado: "cumple" | "falla" | "no_aplica";
  evidencia: string;
  numero: number | null;
}

export function evaluarRegla(v: Verificacion | null, cs: { numero: number; tipo: TipoClausula; texto: string; titulo: string }[], tipoContrato: string): Evaluacion {
  if (!v) return { resultado: "no_aplica", evidencia: "Esta regla se escribe en lenguaje natural: la revisa la IA o el abogado.", numero: null };
  if ("contratos" in v && v.contratos && !v.contratos.includes(tipoContrato as TipoContrato))
    return { resultado: "no_aplica", evidencia: "La regla no aplica a este tipo de contrato.", numero: null };
  const nombre = (n: number) => `cláusula ${n}`;
  if (v.tipo === "requiere_clausula") {
    const c = cs.find((x) => x.tipo === v.clausula);
    return c ? { resultado: "cumple", evidencia: `Se encontró en la ${nombre(c.numero)} (${c.titulo}).`, numero: c.numero }
      : { resultado: "falla", evidencia: "El contrato no tiene una cláusula de este tipo.", numero: null };
  }
  if (v.tipo === "prohibe_clausula") {
    const c = cs.find((x) => x.tipo === v.clausula);
    return c ? { resultado: "falla", evidencia: `La ${nombre(c.numero)} (${c.titulo}) contiene lo que la regla prohíbe.`, numero: c.numero }
      : { resultado: "cumple", evidencia: "El contrato no contiene cláusulas de este tipo.", numero: null };
  }
  if (v.tipo === "max_penalizacion_pct") {
    const penas = cs.filter((c) => c.tipo === "penalizacion" || /pena convencional|penalizacion/.test(normalizar(c.texto)));
    if (!penas.length) return { resultado: "no_aplica", evidencia: "El contrato no tiene penalizaciones.", numero: null };
    for (const c of penas) {
      const p = porcentajes(c.texto);
      if (/por cada dia/.test(normalizar(c.texto))) return { resultado: "falla", evidencia: `La ${nombre(c.numero)} cobra un porcentaje por cada día, sin tope.`, numero: c.numero };
      if (p.length && Math.max(...p) > v.valor)
        return { resultado: "falla", evidencia: `La ${nombre(c.numero)} fija ${fmt(Math.max(...p))} %, más del ${fmt(v.valor)} % permitido.`, numero: c.numero };
    }
    return { resultado: "cumple", evidencia: `Ninguna penalización expresada en porcentaje supera el ${fmt(v.valor)} %.`, numero: null };
  }
  if (v.tipo === "aviso_minimo_dias") {
    const c = cs.find((x) => x.tipo === "renovacion" || /automatic/.test(normalizar(x.texto)));
    if (!c) return { resultado: "no_aplica", evidencia: "El contrato no se renueva automáticamente.", numero: null };
    const d = dias(c.texto);
    if (!d.length) return { resultado: "falla", evidencia: `La ${nombre(c.numero)} no fija un plazo de aviso para evitar la renovación.`, numero: c.numero };
    if (Math.min(...d) < v.valor) return { resultado: "falla", evidencia: `La ${nombre(c.numero)} da ${Math.min(...d)} días de aviso; la regla pide ${fmt(v.valor)}.`, numero: c.numero };
    return { resultado: "cumple", evidencia: `La ${nombre(c.numero)} da ${Math.min(...d)} días de aviso.`, numero: c.numero };
  }
  let patron: RegExp;
  try {
    patron = new RegExp(normalizar(v.patron));
  } catch {
    return { resultado: "no_aplica", evidencia: "El patrón de la regla no es válido.", numero: null };
  }
  const c = cs.find((x) => patron.test(normalizar(x.texto)));
  return c ? { resultado: "cumple", evidencia: `Se encontró en la ${nombre(c.numero)} (${c.titulo}).`, numero: c.numero }
    : { resultado: "falla", evidencia: "No se encontró el texto requerido en ninguna cláusula.", numero: null };
}

// ------------------------------------------------------------------ búsqueda semántica local

const VACIAS = new Set("el la los las un una unos unas de del al a en y o u que se por para con sin su sus lo le les este esta estos estas dicho dicha cual cuales como mas pero si no ni es son sera seran ser haber hay".split(" "));

export function vector(texto: string, dim = 256): number[] {
  const pal = (normalizar(texto).match(/[a-z0-9]+/g) ?? []).filter((w) => !VACIAS.has(w) && w.length > 2).map((w) => w.slice(0, 7));
  const tokens = [...pal, ...pal.slice(1).map((w, i) => `${pal[i]}_${w}`)];
  const v = new Array<number>(dim).fill(0);
  for (const t of tokens) {
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193) >>> 0;
    v[h % dim] += h & 0x80000000 ? 1 : -1;
  }
  const norma = Math.hypot(...v) || 1;
  return v.map((x) => x / norma);
}

export const similitud = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
