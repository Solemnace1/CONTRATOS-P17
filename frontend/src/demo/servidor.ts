/* Servidor simulado para la demo pública (GitHub Pages).
 *
 * Responde las mismas rutas que la API real. Los contratos que subas se leen con pdf.js y se
 * analizan con el mismo analizador por reglas del backend (portado a TypeScript), así que la
 * demo funciona de verdad con tus propios PDF, sin servidor. En producción, además, la IA
 * (Claude) resume y evalúa los riesgos, y Tesseract lee PDFs escaneados. */

import type { Peticion, Respuesta, Transporte } from "@/api/cliente";
import type {
  Clausula,
  Comentario,
  ContratoDetalle,
  ContratoResumen,
  EstadoContrato,
  EstadoRevision,
  Etapa,
  Regla,
  RegistroAuditoria,
  ResultadoReglaSalida,
  TipoContrato,
  Usuario,
  Verificacion,
} from "@/api/tipos";
import arrendamiento from "../../../backend/ejemplos/arrendamiento.txt?raw";
import compraventa from "../../../backend/ejemplos/compraventa.txt?raw";
import confidencialidad from "../../../backend/ejemplos/confidencialidad.txt?raw";
import laboral from "../../../backend/ejemplos/laboral.txt?raw";
import servicios from "../../../backend/ejemplos/servicios.txt?raw";
import { analizar, contraparte, evaluarRegla, normalizar, similitud, vector } from "./analizador";

const CLAVE = "contratos-p17-demo-v2";
export const CONTRASENA_DEMO = "Demo-Contratos-2026";
const BASE = import.meta.env.BASE_URL;

type Cl = Clausula & { vec: number[] };
type Ct = Omit<ContratoResumen, "riesgos" | "revisadas" | "total_clausulas"> & {
  usado_ocr: boolean;
  analizado_con: string | null;
  texto: string;
  archivo?: string; // base64 de PDFs pequeños subidos; los ejemplos se leen de /ejemplos
  ejemplo?: string;
  clausulas: Cl[];
  reglas: Omit<ResultadoReglaSalida, "nombre" | "descripcion">[];
  eliminado?: boolean;
};
interface Estado {
  usuarios: Usuario[];
  reglas: (Regla & { eliminado?: boolean })[];
  contratos: Ct[];
  auditoria: RegistroAuditoria[];
  sesion: string | null;
}

const uid = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
const ahora = () => new Date().toISOString();
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const REGLAS_BASE: [string, string, Verificacion | null][] = [
  ["Terminación anticipada obligatoria", "Ningún contrato sin cláusula de terminación anticipada o rescisión.", { tipo: "requiere_clausula", clausula: "terminacion" }],
  ["Penalizaciones de máximo 20 %", "Las penas convencionales no pueden superar el 20 % del monto del contrato.", { tipo: "max_penalizacion_pct", valor: 20 }],
  ["Renovación automática con 30 días de aviso", "Si el contrato se renueva solo, debe dar al menos 30 días para avisar que no se renueva.", { tipo: "aviso_minimo_dias", valor: 30 }],
  ["Sin no competencia en contratos laborales", "No aceptamos cláusulas de no competencia en contratos de trabajo.", { tipo: "prohibe_clausula", clausula: "no_competencia", contratos: ["laboral"] }],
  ["Tribunales de Chihuahua", "Los conflictos deben resolverse ante tribunales de la ciudad de Chihuahua.", { tipo: "requiere_texto", patron: "tribunales .{0,40}chihuahua" }],
  ["Garantía de cumplimiento", "La contraparte debe garantizar el cumplimiento con fianza, depósito o pagaré.", null],
];

const EJEMPLOS: [string, string, string, string, string][] = [
  ["arrendamiento", arrendamiento, "Contrato de arrendamiento - Café La Nogalera.pdf", "Café La Nogalera", "Inmobiliaria Sierra Tarahumara"],
  ["servicios", servicios, "Servicios de software - Distribuidora Norteña.pdf", "Distribuidora Norteña de Alimentos", "Desarrollos Digitales Cumbres"],
  ["compraventa", compraventa, "Compraventa de tractor - Nogaleras del Conchos.pdf", "Nogaleras del Conchos", "Roberto Galindo Terrazas"],
  ["laboral", laboral, "Contrato laboral - Coordinador de Rutas.pdf", "Logística del Desierto", "Javier Alonso Prieto Vega"],
  ["confidencialidad", confidencialidad, "Convenio de confidencialidad - Paso del Norte.pdf", "Agroindustrias Paso del Norte", "Consultoría Financiera Altozano"],
];

function sumarMeses(f: string, m: number) {
  const d = new Date(`${f}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
}

/** Corre el mismo análisis que el backend con proveedor "reglas". */
function aplicarAnalisis(c: Ct, texto: string, reglas: Regla[]) {
  const { md, clausulas } = analizar(texto, c.tipo);
  if (c.tipo === "otro" && md.tipo !== "otro") c.tipo = md.tipo;
  c.contraparte ||= contraparte(md.partes, c.cliente);
  c.fecha_firma ||= md.fechaFirma;
  if (!c.fecha_vencimiento && c.fecha_firma && md.mesesVigencia) c.fecha_vencimiento = sumarMeses(c.fecha_firma, md.mesesVigencia);
  c.texto = texto;
  c.clausulas = clausulas.map((x) => ({
    id: uid(), contrato_id: c.id, numero: x.numero, titulo: x.titulo.slice(0, 300), texto_original: x.texto, resumen: x.resumen,
    tipo: x.tipo, riesgo: x.riesgo, explicacion_riesgo: x.explicacion, cita_riesgo: x.cita, estado_revision: "pendiente",
    revisada_por: null, revisada_en: null, version: 1, comentarios: [], vec: vector(`${x.titulo}. ${x.texto}`),
  }));
  c.analizado_con = "reglas";
  evaluarReglas(c, reglas);
}

function evaluarReglas(c: Ct, reglas: Regla[]) {
  const por = new Map(c.clausulas.map((x) => [x.numero, x.id]));
  c.reglas = reglas
    .filter((r) => r.activa)
    .map((r) => {
      const ev = evaluarRegla(r.verificacion, c.clausulas.map((x) => ({ numero: x.numero, tipo: x.tipo, texto: x.texto_original, titulo: x.titulo })), c.tipo);
      const resultado = !r.verificacion ? "no_aplica" : ev.resultado;
      const evidencia = !r.verificacion ? "Regla en lenguaje natural: en la demo no hay IA; con la API de Claude se revisa automáticamente." : ev.evidencia;
      return { id: uid(), regla_id: r.id, resultado, evidencia, clausula_id: ev.numero ? por.get(ev.numero) ?? null : null };
    });
}

function sembrar(): Estado {
  const ab: Usuario = { id: uid(), nombre_completo: "Lic. Andrea Villalobos Terrazas", correo: "abogado@ejemplo.mx", rol: "abogado", activo: true, totp_activo: false, ultimo_login: null, preferencias_alertas: {} };
  const as: Usuario = { id: uid(), nombre_completo: "Jorge Luis Ochoa Prieto", correo: "asistente@ejemplo.mx", rol: "asistente", activo: true, totp_activo: false, ultimo_login: null, preferencias_alertas: {} };
  const reglas: Regla[] = REGLAS_BASE.map(([nombre, descripcion, verificacion], i) => ({ id: uid(), nombre, descripcion, verificacion, activa: true, version: 1, creado_en: new Date(Date.now() - (10 - i) * 864e5).toISOString() }));
  const contratos: Ct[] = EJEMPLOS.map(([clave, texto, archivo, cliente, contraparte], i) => {
    const c: Ct = {
      id: uid(), nombre_archivo: archivo, cliente, contraparte, tipo: clave as TipoContrato, fecha_firma: null, fecha_vencimiento: null,
      estado: "pendiente", etapa: "listo", progreso: 100, error: null, paginas: clave === "arrendamiento" || clave === "servicios" ? 2 : 1,
      creado_en: new Date(Date.now() - (i + 1) * 36e5 * 7).toISOString(), actualizado_en: ahora(), version: 1, usado_ocr: false,
      analizado_con: "reglas", texto: "", ejemplo: clave, clausulas: [], reglas: [],
    };
    aplicarAnalisis(c, texto, reglas);
    return c;
  });
  // Avance realista en el arrendamiento
  const arr = contratos[0];
  arr.clausulas.slice(0, 4).forEach((x) => Object.assign(x, { estado_revision: "revisada", revisada_por: ab.id, revisada_en: ahora() }));
  const renov = arr.clausulas.find((x) => x.tipo === "renovacion")!;
  renov.estado_revision = "con_duda";
  renov.comentarios.push({ id: uid(), autor: { id: ab.id, nombre_completo: ab.nombre_completo }, contenido: "Pedir 60 días de aviso y tope de incremento del 5 %.", creado_en: ahora() });
  arr.clausulas.find((x) => x.titulo.includes("moratorios"))!.comentarios.push({ id: uid(), autor: { id: as.id, nombre_completo: as.nombre_completo }, contenido: "El cliente dice que en otro local le cobraban 2 % mensual.", creado_en: ahora() });
  arr.estado = "en_revision";
  // Bitácora inicial para que el tablero no arranque vacío.
  const hace = (min: number) => new Date(Date.now() - min * 6e4).toISOString();
  const reg = (u: Usuario | null, accion: string, entidad: string, c: Ct, min: number, detalle: Record<string, unknown> = {}): RegistroAuditoria =>
    ({ id: uid(), usuario_id: u?.id ?? null, accion, entidad, entidad_id: c.id, expediente_id: c.id, detalle, ip: "demo", creado_en: hace(min) });
  const auditoria: RegistroAuditoria[] = [
    reg(ab, "comentar", "clausula", arr, 12, { numero: renov.numero }),
    reg(ab, "revisar", "clausula", arr, 15, { a: "con_duda", numero: renov.numero }),
    reg(as, "comentar", "clausula", arr, 40),
    reg(ab, "revisar", "clausula", arr, 55, { a: "revisada" }),
    ...contratos.slice(1, 4).flatMap((c, i) => [reg(null, "analizar", "contrato", c, 90 + i * 60, { con: "reglas" }), reg(as, "subir", "contrato", c, 91 + i * 60)]),
    reg(null, "analizar", "contrato", arr, 400, { con: "reglas" }),
    reg(ab, "subir", "contrato", arr, 401),
  ];
  return { usuarios: [ab, as], reglas, contratos, auditoria, sesion: null };
}

let db: Estado = cargar();
function cargar(): Estado {
  try {
    const s = localStorage.getItem(CLAVE);
    if (s) return JSON.parse(s);
  } catch {
    /* memoria */
  }
  return sembrar();
}
function guardar() {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(db));
  } catch {
    /* sin espacio: se queda en memoria */
  }
}
export function restablecerDemo() {
  const correo = db.usuarios.find((u) => u.id === db.sesion)?.correo;
  db = sembrar();
  db.sesion = db.usuarios.find((u) => u.correo === correo)?.id ?? null;
  guardar();
}

// ------------------------------------------------------------------ utilidades

class Fallo extends Error {
  constructor(public estado: number, public codigo: string, mensaje: string, public detalle: unknown = null) {
    super(mensaje);
  }
}
const no = () => new Fallo(404, "no_encontrado", "No encontrado.");
const SOLO_ABOGADO = new Set(["contrato:eliminar", "regla:administrar", "reporte:exportar", "usuario:administrar", "auditoria:ver", "datos_cliente:administrar"]);
function exigir(u: Usuario, accion: string) {
  if (SOLO_ABOGADO.has(accion) && u.rol !== "abogado") throw new Fallo(403, "sin_permiso", "No tienes permiso.");
}
function version<T extends { version: number }>(o: T, v: unknown) {
  if (o.version !== v) throw new Fallo(409, "conflicto_version", "Alguien más modificó este registro. Recarga para ver los cambios.", { version_actual: o.version });
  o.version += 1;
}
function auditar(u: Usuario | null, accion: string, entidad: string, entidad_id: string | null, contrato: string | null = null, detalle: Record<string, unknown> = {}) {
  db.auditoria.unshift({ id: uid(), usuario_id: u?.id ?? null, accion, entidad, entidad_id, expediente_id: contrato, detalle, ip: "demo", creado_en: ahora() });
  db.auditoria = db.auditoria.slice(0, 400);
}
const vivos = () => db.contratos.filter((c) => !c.eliminado);
const contrato = (id: string) => {
  const c = vivos().find((x) => x.id === id);
  if (!c) throw no();
  return c;
};
const quitarVec = ({ vec: _v, ...x }: Cl): Clausula => x;
function resumen(c: Ct): ContratoResumen {
  const { usado_ocr: _a, analizado_con: _b, texto: _t, archivo: _f, ejemplo: _e, clausulas, reglas: _r, eliminado: _d, ...r } = c;
  return {
    ...r,
    riesgos: { alto: clausulas.filter((x) => x.riesgo === "alto").length, medio: clausulas.filter((x) => x.riesgo === "medio").length, bajo: clausulas.filter((x) => x.riesgo === "bajo").length },
    revisadas: clausulas.filter((x) => x.estado_revision === "revisada").length,
    total_clausulas: clausulas.length,
  };
}
function detalle(c: Ct): ContratoDetalle {
  const orden = { falla: 0, cumple: 1, no_aplica: 2 };
  const reglas = c.reglas
    .map((r) => {
      const regla = db.reglas.find((x) => x.id === r.regla_id && !x.eliminado && x.activa);
      return regla ? { ...r, nombre: regla.nombre, descripcion: regla.descripcion } : null;
    })
    .filter((x): x is ResultadoReglaSalida => !!x)
    .sort((a, b) => orden[a.resultado] - orden[b.resultado] || a.nombre.localeCompare(b.nombre));
  const rev = c.clausulas.filter((x) => x.estado_revision === "revisada").length;
  return { ...resumen(c), usado_ocr: c.usado_ocr, analizado_con: c.analizado_con, clausulas: c.clausulas.map(quitarVec), reglas, progreso_revision: c.clausulas.length ? Math.round((100 * rev) / c.clausulas.length) : 0 };
}
const pagina = <T,>(xs: T[], q: Record<string, string>) => {
  const p = Number(q.pagina ?? 1);
  const l = Number(q.limite ?? 20);
  return { elementos: xs.slice((p - 1) * l, p * l), total: xs.length, pagina: p, limite: l };
};
const coincide = (t: string | null | undefined, q: string) => !!t && normalizar(t).includes(normalizar(q));
const archivo = (blob: Blob, nombre: string) => ({ __archivo: { blob, nombre } });

function fragmento(texto: string, q: string, ancho = 110) {
  const n = normalizar(texto);
  let i = n.indexOf(normalizar(q));
  if (i < 0) i = Math.max(0, ...normalizar(q).split(" ").filter((w) => w.length > 3).map((w) => n.indexOf(w)).filter((x) => x >= 0).slice(0, 1));
  const ini = Math.max(0, i - ancho);
  const fin = Math.min(texto.length, i + q.length + ancho);
  return (ini ? "…" : "") + texto.slice(ini, fin).replace(/\s+/g, " ").trim() + (fin < texto.length ? "…" : "");
}

// ------------------------------------------------------------------ procesamiento en "segundo plano"

async function procesar(c: Ct, datos: ArrayBuffer) {
  const etapa = async (e: Etapa, p: number, ms: number) => {
    c.etapa = e;
    c.progreso = p;
    guardar();
    await dormir(ms);
  };
  try {
    await etapa("leyendo", 10, 500);
    const { textoDePdf } = await import("./pdf");
    const { texto, paginas } = await textoDePdf(datos);
    c.paginas = paginas;
    if (texto.replace(/\s/g, "").length < 50)
      throw new Error("Este PDF parece escaneado (no tiene texto seleccionable). En la demo no hay OCR; el servidor real lo lee con Tesseract.");
    await etapa("extrayendo", 45, 600);
    await etapa("analizando", 65, 700);
    aplicarAnalisis(c, texto, db.reglas.filter((r) => !r.eliminado));
    if (!c.clausulas.length) throw new Error("No se encontraron cláusulas en el documento.");
    await etapa("reglas", 85, 500);
    c.etapa = "listo";
    c.progreso = 100;
    auditar(null, "analizar", "contrato", c.id, c.id, { con: "reglas", clausulas: c.clausulas.length });
  } catch (e) {
    c.etapa = "error";
    c.error = e instanceof Error ? e.message : "Error al procesar el contrato.";
  }
  guardar();
}

// ------------------------------------------------------------------ rutas

type Manejador = (m: string[], q: Record<string, string>, cuerpo: any, u: Usuario, p: Peticion) => unknown;
const rutas: [string, RegExp, Manejador][] = [];
const ruta = (metodo: string, patron: string, fn: Manejador) => rutas.push([metodo, new RegExp(`^${patron.replace(/:id/g, "([^/]+)")}$`), fn]);

ruta("GET", "/auth/me", (_m, _q, _c, u) => u);
ruta("POST", "/auth/logout", () => { db.sesion = null; });
ruta("POST", "/auth/logout-todas", () => { db.sesion = null; });
ruta("PUT", "/auth/me/contrasena", (_m, _q, c) => {
  if (c.actual !== CONTRASENA_DEMO) throw new Fallo(400, "contrasena_incorrecta", "La contraseña actual no es correcta.");
  throw new Fallo(422, "demo", "En la demo la contraseña no se puede cambiar.");
});
ruta("POST", "/auth/me/2fa", (_m, _q, _c, u) => ({ secreto: "JBSWY3DPEHPK3PXP", uri: `otpauth://totp/Contratos%20P17:${u.correo}?secret=JBSWY3DPEHPK3PXP&issuer=Contratos%20P17` }));
ruta("POST", "/auth/me/2fa/confirmar", (_m, _q, c, u) => {
  if (!/^\d{6}$/.test(c.codigo)) throw new Fallo(400, "codigo_2fa_invalido", "El código debe tener 6 dígitos.");
  u.totp_activo = true;
  return u;
});
ruta("GET", "/auth/sesiones", () => [{ id: "demo", creado_en: ahora(), expira_en: new Date(Date.now() + 7 * 864e5).toISOString(), ip: "Este navegador", user_agent: navigator.userAgent, actual: true }]);
ruta("GET", "/usuarios", (_m, _q, _c, u) => { exigir(u, "usuario:administrar"); return db.usuarios; });
ruta("POST", "/usuarios", (_m, _q, c, u) => {
  exigir(u, "usuario:administrar");
  if ((c.contrasena ?? "").length < 12) throw new Fallo(422, "contrasena_debil", "La contraseña debe tener al menos 12 caracteres.");
  if (db.usuarios.some((x) => x.correo === String(c.correo).toLowerCase())) throw new Fallo(409, "correo_duplicado", "Ya existe un usuario con ese correo.");
  const n: Usuario = { id: uid(), nombre_completo: c.nombre_completo, correo: String(c.correo).toLowerCase(), rol: c.rol, activo: true, totp_activo: false, ultimo_login: null, preferencias_alertas: {} };
  db.usuarios.push(n);
  auditar(u, "crear", "usuario", n.id);
  return n;
});
ruta("PATCH", "/usuarios/:id", ([id], _q, c, u) => {
  exigir(u, "usuario:administrar");
  const x = db.usuarios.find((y) => y.id === id);
  if (!x) throw no();
  if (x.id === u.id && c.activo === false) throw new Fallo(400, "operacion_invalida", "No puedes quitarte acceso a ti mismo.");
  Object.assign(x, c);
  return x;
});

// contratos
ruta("GET", "/contratos", (_m, q) => {
  const xs = vivos()
    .filter((c) => (!q.estado || c.estado === q.estado) && (!q.tipo || c.tipo === q.tipo) && (!q.cliente || c.cliente.toLowerCase() === q.cliente.toLowerCase()))
    .filter((c) => !q.buscar || coincide(c.cliente, q.buscar) || coincide(c.contraparte, q.buscar) || coincide(c.nombre_archivo, q.buscar))
    .sort((a, b) => b.creado_en.localeCompare(a.creado_en));
  const r = pagina(xs, q);
  return { ...r, elementos: r.elementos.map(resumen) };
});
ruta("POST", "/contratos", async (_m, _q, f: FormData, u, p) => {
  const arch = f.get("archivo") as File | null;
  const cliente = String(f.get("cliente") ?? "").trim();
  if (!cliente) throw new Fallo(422, "validacion", "Escribe el nombre del cliente.");
  if (!arch || !arch.name.toLowerCase().endsWith(".pdf")) throw new Fallo(422, "archivo_invalido", "Solo se aceptan archivos PDF.");
  if (arch.size > 25 * 1024 * 1024) throw new Fallo(413, "archivo_invalido", "El archivo supera 25 MB.");
  const datos = await arch.arrayBuffer();
  if (new TextDecoder().decode(datos.slice(0, 5)) !== "%PDF-") throw new Fallo(422, "archivo_invalido", "Solo se aceptan archivos PDF.");
  for (const x of [20, 45, 70, 100]) {
    p.progreso?.(x);
    await dormir(120);
  }
  let b64: string | undefined;
  if (datos.byteLength < 400 * 1024) {
    let s = "";
    new Uint8Array(datos).forEach((x) => (s += String.fromCharCode(x)));
    b64 = btoa(s);
  }
  const c: Ct = {
    id: uid(), nombre_archivo: arch.name.replace(/^.*[\\/]/, ""), cliente, contraparte: String(f.get("contraparte") ?? "").trim() || null,
    tipo: (f.get("tipo") as TipoContrato) || "otro", fecha_firma: null, fecha_vencimiento: null, estado: "pendiente", etapa: "en_cola", progreso: 0,
    error: null, paginas: 0, creado_en: ahora(), actualizado_en: ahora(), version: 1, usado_ocr: false, analizado_con: null, texto: "", archivo: b64,
    clausulas: [], reglas: [],
  };
  db.contratos.push(c);
  auditar(u, "subir", "contrato", c.id, c.id, { nombre: c.nombre_archivo, cliente });
  void procesar(c, datos);
  return resumen(c);
});
ruta("GET", "/contratos/:id", ([id], _q, _c, u) => {
  const c = contrato(id);
  auditar(u, "ver", "contrato", id, id);
  return detalle(c);
});
ruta("GET", "/contratos/:id/estado", ([id]) => resumen(contrato(id)));
ruta("GET", "/contratos/:id/clausulas", ([id]) => detalle(contrato(id)).clausulas);
ruta("PUT", "/contratos/:id", ([id], _q, cu, u) => {
  const c = contrato(id);
  version(c, cu.version);
  const { version: _v, ...resto } = cu;
  Object.assign(c, resto, { actualizado_en: ahora() });
  if ("tipo" in resto) evaluarReglas(c, db.reglas.filter((r) => !r.eliminado));
  auditar(u, "editar", "contrato", id, id, resto);
  return resumen(c);
});
ruta("POST", "/contratos/:id/reintentar", ([id]) => {
  const c = contrato(id);
  if (!c.archivo && !c.ejemplo) throw new Fallo(409, "sin_archivo", "En la demo solo se conservan archivos de menos de 400 KB.");
  c.etapa = "en_cola";
  c.error = null;
  void (async () => {
    const datos = c.archivo ? Uint8Array.from(atob(c.archivo), (x) => x.charCodeAt(0)).buffer : await (await fetch(`${BASE}ejemplos/${c.ejemplo}.pdf`)).arrayBuffer();
    await procesar(c, datos);
  })();
  return resumen(c);
});
ruta("DELETE", "/contratos/:id", ([id], _q, _c, u) => {
  exigir(u, "contrato:eliminar");
  contrato(id).eliminado = true;
  auditar(u, "eliminar", "contrato", id, id);
});
ruta("GET", "/contratos/:id/original", async ([id], _q, _c, u) => {
  const c = contrato(id);
  auditar(u, "descargar", "contrato", id, id);
  if (c.ejemplo) return archivo(await (await fetch(`${BASE}ejemplos/${c.ejemplo}.pdf`)).blob(), c.nombre_archivo);
  if (c.archivo) return archivo(new Blob([Uint8Array.from(atob(c.archivo), (x) => x.charCodeAt(0))], { type: "application/pdf" }), c.nombre_archivo);
  throw new Fallo(404, "no_encontrado", "En la demo solo se conservan archivos de menos de 400 KB.");
});
const RIESGO = { alto: "Riesgo alto", medio: "Riesgo medio", bajo: "Riesgo bajo", ninguno: "Sin riesgo detectado" };
const RES = { cumple: "Cumple", falla: "No cumple", no_aplica: "No aplica" };
const REV: Record<EstadoRevision, string> = { pendiente: "Pendiente", revisada: "Revisada", con_duda: "Con duda" };
ruta("GET", "/contratos/:id/reporte.pdf", async ([id], _q, _c, u) => {
  const { pdfTexto } = await import("./pdf");
  exigir(u, "reporte:exportar");
  const c = contrato(id);
  if (c.etapa !== "listo") throw new Fallo(409, "en_proceso", "El contrato todavía se está analizando.");
  const d = detalle(c);
  const b: { texto: string; tamano?: number; negrita?: boolean; espacio?: number }[] = [
    { texto: "Revisión de contrato", tamano: 22, negrita: true }, { texto: d.nombre_archivo, tamano: 11, espacio: 4 },
    { texto: `Cliente: ${d.cliente}`, espacio: 18 }, { texto: `Contraparte: ${d.contraparte ?? "-"}` }, { texto: `Tipo: ${d.tipo}` },
    { texto: `Fecha de firma: ${d.fecha_firma ?? "-"}   Vencimiento: ${d.fecha_vencimiento ?? "-"}` },
    { texto: `Cláusulas: ${d.clausulas.length}   Revisadas: ${d.progreso_revision} %` },
    { texto: "Este reporte resume un análisis asistido. Cada riesgo indica qué revisar; la decisión final es del abogado responsable.", tamano: 8, espacio: 10 },
    { texto: "Resumen de riesgos", tamano: 15, negrita: true, espacio: 18 },
    { texto: `Alto: ${d.riesgos.alto}   Medio: ${d.riesgos.medio}   Bajo: ${d.riesgos.bajo}`, espacio: 4 },
  ];
  const orden = { alto: 0, medio: 1, bajo: 2, ninguno: 3 };
  for (const x of [...d.clausulas].filter((x) => x.riesgo !== "ninguno").sort((a, z) => orden[a.riesgo] - orden[z.riesgo])) {
    b.push({ texto: `${RIESGO[x.riesgo]} · Cláusula ${x.numero}. ${x.titulo}`, negrita: true, espacio: 8 }, { texto: x.explicacion_riesgo ?? "" });
    if (x.cita_riesgo) b.push({ texto: `"${x.cita_riesgo}"`, tamano: 8.5 });
  }
  b.push({ texto: "Lista de verificación del despacho", tamano: 15, negrita: true, espacio: 18 });
  for (const r of d.reglas) b.push({ texto: `${RES[r.resultado]} · ${r.nombre}`, negrita: true, espacio: 6 }, { texto: r.evidencia ?? "", tamano: 9 });
  b.push({ texto: "Detalle de cláusulas", tamano: 15, negrita: true, espacio: 18 });
  for (const x of d.clausulas) {
    b.push({ texto: `${x.numero}. ${x.titulo}`, negrita: true, espacio: 8 }, { texto: `Resumen: ${x.resumen}`, tamano: 9.5 }, { texto: `Riesgo: ${RIESGO[x.riesgo]} · Revisión: ${REV[x.estado_revision]}`, tamano: 9 });
    for (const k of x.comentarios) b.push({ texto: `Comentario de ${k.autor.nombre_completo}: ${k.contenido}`, tamano: 8.5 });
  }
  auditar(u, "exportar", "reporte", id, id);
  return archivo(pdfTexto(b), `Revision - ${d.cliente}.pdf`);
});

// cláusulas
function clausula(id: string): [Cl, Ct] {
  for (const c of vivos()) {
    const x = c.clausulas.find((y) => y.id === id);
    if (x) return [x, c];
  }
  throw no();
}
ruta("PUT", "/clausulas/:id", ([id], _q, cu, u) => {
  const [x, c] = clausula(id);
  version(x, cu.version);
  x.estado_revision = cu.estado_revision;
  x.revisada_por = cu.estado_revision === "pendiente" ? null : u.id;
  x.revisada_en = cu.estado_revision === "pendiente" ? null : ahora();
  if (c.estado !== "firmado") {
    const est = c.clausulas.map((y) => y.estado_revision);
    c.estado = (est.every((e) => e === "revisada") ? "revisado" : est.some((e) => e !== "pendiente") ? "en_revision" : "pendiente") as EstadoContrato;
  }
  auditar(u, "revisar", "clausula", id, c.id, { a: cu.estado_revision, numero: x.numero });
  return quitarVec(x);
});
ruta("POST", "/clausulas/:id/comentarios", ([id], _q, cu, u) => {
  const [x, c] = clausula(id);
  if (!cu.contenido?.trim()) throw new Fallo(422, "validacion", "El comentario está vacío.");
  const k: Comentario = { id: uid(), autor: { id: u.id, nombre_completo: u.nombre_completo }, contenido: cu.contenido.trim(), creado_en: ahora() };
  x.comentarios.push(k);
  auditar(u, "comentar", "clausula", id, c.id, { numero: x.numero });
  return k;
});

// reglas
const reglasVivas = () => db.reglas.filter((r) => !r.eliminado);
function reevaluar() {
  vivos().filter((c) => c.etapa === "listo").forEach((c) => evaluarReglas(c, reglasVivas()));
}
function validarVerif(v: Verificacion | null) {
  if (!v) return;
  if (["max_penalizacion_pct", "aviso_minimo_dias"].includes(v.tipo) && !(Number((v as { valor: number }).valor) > 0))
    throw new Fallo(422, "verificacion_invalida", "La verificación necesita un valor numérico.");
  if (v.tipo === "requiere_texto") {
    try {
      new RegExp(v.patron);
    } catch {
      throw new Fallo(422, "verificacion_invalida", "El patrón no es válido.");
    }
  }
}
ruta("GET", "/reglas", () => reglasVivas());
ruta("POST", "/reglas", (_m, _q, cu, u) => {
  exigir(u, "regla:administrar");
  validarVerif(cu.verificacion);
  const r: Regla = { id: uid(), nombre: cu.nombre, descripcion: cu.descripcion, verificacion: cu.verificacion ?? null, activa: cu.activa ?? true, version: 1, creado_en: ahora() };
  db.reglas.push(r);
  reevaluar();
  auditar(u, "crear", "regla", r.id);
  return r;
});
ruta("PUT", "/reglas/:id", ([id], _q, cu, u) => {
  exigir(u, "regla:administrar");
  const r = reglasVivas().find((x) => x.id === id);
  if (!r) throw no();
  validarVerif(cu.verificacion);
  version(r, cu.version);
  const { version: _v, ...resto } = cu;
  Object.assign(r, resto);
  reevaluar();
  auditar(u, "editar", "regla", id);
  return r;
});
ruta("DELETE", "/reglas/:id", ([id], _q, _c, u) => {
  exigir(u, "regla:administrar");
  const r = reglasVivas().find((x) => x.id === id);
  if (!r) throw no();
  r.eliminado = true;
  auditar(u, "eliminar", "regla", id);
});

// búsqueda y panel
ruta("GET", "/buscar", (_m, q) => {
  const consulta = q.q ?? "";
  const vq = vector(consulta);
  const res: { r: ReturnType<typeof crear>; s: number }[] = [];
  function crear(c: Ct, x: Cl, s: number) {
    return { contrato_id: c.id, contrato: c.nombre_archivo, cliente: c.cliente, clausula_id: x.id, clausula_numero: x.numero, clausula_titulo: x.titulo, fragmento: fragmento(x.texto_original, consulta), puntaje: Number(s.toFixed(3)) };
  }
  for (const c of vivos())
    for (const x of c.clausulas) {
      if (normalizar(`${x.titulo} ${x.texto_original}`).includes(normalizar(consulta))) res.push({ r: crear(c, x, 1), s: 1 });
      else {
        const s = similitud(vq, x.vec);
        if (s >= 0.12) res.push({ r: crear(c, x, s), s });
      }
    }
  return res.sort((a, b) => b.s - a.s).slice(0, 20).map((x) => x.r);
});
ruta("GET", "/dashboard/resumen", () => {
  const sem = Date.now() - 7 * 864e5;
  const mes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const cs = vivos();
  return {
    contratos_pendientes: cs.filter((c) => ["pendiente", "en_revision"].includes(c.estado) && c.etapa === "listo").length,
    en_proceso: cs.filter((c) => !["listo", "error"].includes(c.etapa)).length,
    riesgos_altos_semana: cs.filter((c) => Date.parse(c.creado_en) >= sem).flatMap((c) => c.clausulas).filter((x) => x.riesgo === "alto").length,
    revisados_mes: cs.filter((c) => ["revisado", "firmado"].includes(c.estado) && Date.parse(c.actualizado_en) >= mes).length,
    clausulas_por_revisar: cs.flatMap((c) => c.clausulas).filter((x) => x.estado_revision !== "revisada" && ["alto", "medio"].includes(x.riesgo)).length,
  };
});
ruta("GET", "/dashboard/actividad", () =>
  db.auditoria
    .filter((a) => ["subir", "analizar", "revisar", "comentar", "exportar"].includes(a.accion))
    .slice(0, 12)
    .map((a) => ({ fecha: a.creado_en, accion: a.accion, entidad: a.entidad, contrato_id: a.expediente_id, contrato: db.contratos.find((c) => c.id === a.expediente_id)?.nombre_archivo ?? null, usuario: db.usuarios.find((x) => x.id === a.usuario_id)?.nombre_completo ?? null })));
ruta("GET", "/auditoria", (_m, q, _c, u) => {
  exigir(u, "auditoria:ver");
  return pagina(db.auditoria.filter((a) => (!q.accion || a.accion === q.accion) && (!q.usuario_id || a.usuario_id === q.usuario_id)), { ...q, limite: q.limite ?? "50" });
});
ruta("GET", "/clientes", () => {
  const m = new Map<string, number>();
  vivos().forEach((c) => m.set(c.cliente, (m.get(c.cliente) ?? 0) + 1));
  return [...m].sort().map(([cliente, contratos]) => ({ cliente, contratos }));
});
ruta("GET", "/clientes/:id/exportar", ([cliente], _q, _c, u) => {
  exigir(u, "datos_cliente:administrar");
  const nombre = decodeURIComponent(cliente);
  const cs = db.contratos.filter((c) => c.cliente.toLowerCase() === nombre.toLowerCase());
  if (!cs.length) throw new Fallo(404, "no_encontrado", "No hay contratos de ese cliente.");
  const datos = cs.map((c) => ({ contrato: c.nombre_archivo, cliente: c.cliente, contraparte: c.contraparte, tipo: c.tipo, estado: c.estado, clausulas: c.clausulas.map((x) => ({ numero: x.numero, titulo: x.titulo, texto: x.texto_original, resumen: x.resumen, riesgo: x.riesgo, comentarios: x.comentarios.map((k) => k.contenido) })) }));
  auditar(u, "exportar", "cliente", null, null, { contratos: cs.length });
  return archivo(new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" }), `datos-${nombre}.json`);
});
ruta("DELETE", "/clientes/:id", ([cliente], q, _c, u) => {
  exigir(u, "datos_cliente:administrar");
  const nombre = decodeURIComponent(cliente);
  if ((q.confirmacion ?? "").trim().toLowerCase() !== nombre.trim().toLowerCase()) throw new Fallo(422, "confirmacion", "Escribe el nombre exacto del cliente para confirmar.");
  const antes = db.contratos.length;
  db.contratos = db.contratos.filter((c) => c.cliente.toLowerCase() !== nombre.toLowerCase());
  if (db.contratos.length === antes) throw new Fallo(404, "no_encontrado", "No hay contratos de ese cliente.");
  auditar(u, "eliminar", "cliente", null, null, { definitivo: true });
});
ruta("POST", "/demo/restablecer", () => { restablecerDemo(); return null; });

// ------------------------------------------------------------------ transporte

const responder = (estado: number, datos: unknown): Respuesta => ({ estado, datos: datos == null ? datos : JSON.parse(JSON.stringify(datos)) });

export const transporteDemo: Transporte = async (p: Peticion) => {
  await dormir(100 + Math.random() * 150);
  const q = Object.fromEntries(Object.entries(p.query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)]));
  if (p.ruta === "/auth/login") {
    const c = p.cuerpo as { correo: string; contrasena: string };
    const u = db.usuarios.find((x) => x.correo === c.correo.trim().toLowerCase() && x.activo);
    if (!u || c.contrasena !== CONTRASENA_DEMO) return responder(401, { codigo: "credenciales_invalidas", mensaje: "Correo o contraseña incorrectos." });
    db.sesion = u.id;
    u.ultimo_login = ahora();
    auditar(u, "login", "usuario", u.id);
    guardar();
    return responder(200, { access_token: `demo.${u.id}`, expira_en_segundos: 900, debe_configurar_2fa: false });
  }
  if (p.ruta === "/auth/refresh")
    return db.sesion ? responder(200, { access_token: `demo.${db.sesion}`, expira_en_segundos: 900, debe_configurar_2fa: false }) : responder(401, { codigo: "no_autenticado", mensaje: "No hay sesión." });
  if (p.ruta === "/auth/recuperar") return responder(202, null);
  const u = db.usuarios.find((x) => x.id === db.sesion && x.activo);
  if (!u) return responder(401, { codigo: "no_autenticado", mensaje: "Sesión inválida o expirada." });
  for (const [metodo, re, fn] of rutas) {
    if (metodo !== p.metodo) continue;
    const m = re.exec(p.ruta);
    if (!m) continue;
    try {
      const r = await fn(m.slice(1), q, p.cuerpo, u, p);
      guardar();
      if (r && typeof r === "object" && "__archivo" in r) return { estado: 200, datos: null, archivo: (r as { __archivo: { blob: Blob; nombre: string } }).__archivo };
      return responder(r === undefined ? 204 : p.metodo === "POST" && !p.ruta.startsWith("/demo") ? 201 : 200, r ?? null);
    } catch (e) {
      if (e instanceof Fallo) return responder(e.estado, { codigo: e.codigo, mensaje: e.message, detalle: e.detalle });
      console.error(e);
      return responder(500, { codigo: "error", mensaje: "Error en la demo." });
    }
  }
  return responder(404, { codigo: "no_encontrado", mensaje: "Ruta no encontrada." });
};
