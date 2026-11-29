// Etiquetas legibles (en español; se traducen con t()).
import type { EstadoContrato, EstadoRevision, Etapa, ResultadoRegla, Riesgo, TipoClausula, TipoContrato } from "@/api/tipos";

export const TIPOS_CONTRATO: Record<TipoContrato, string> = {
  arrendamiento: "Arrendamiento",
  servicios: "Prestación de servicios",
  compraventa: "Compraventa",
  laboral: "Laboral",
  confidencialidad: "Confidencialidad",
  otro: "Otro",
};

export const ESTADOS_CONTRATO: Record<EstadoContrato, string> = {
  pendiente: "Pendiente",
  en_revision: "En revisión",
  revisado: "Revisado",
  firmado: "Firmado",
};

export const ETAPAS: Record<Etapa, string> = {
  en_cola: "En espera",
  leyendo: "Leyendo PDF",
  ocr: "Leyendo páginas escaneadas",
  extrayendo: "Extrayendo cláusulas",
  analizando: "Analizando riesgos",
  reglas: "Revisando reglas del despacho",
  listo: "Listo",
  error: "Error",
};

export const TIPOS_CLAUSULA: Record<TipoClausula, string> = {
  objeto: "Objeto",
  plazo: "Plazo",
  pago: "Pago",
  penalizacion: "Penalización",
  terminacion: "Terminación",
  confidencialidad: "Confidencialidad",
  renovacion: "Renovación",
  no_competencia: "No competencia",
  otra: "Otra",
};

export const RIESGOS: Record<Riesgo, string> = { alto: "Riesgo alto", medio: "Riesgo medio", bajo: "Riesgo bajo", ninguno: "Sin riesgo" };
export const REVISION: Record<EstadoRevision, string> = { pendiente: "Pendiente", revisada: "Revisada", con_duda: "Con duda" };
export const RESULTADOS: Record<ResultadoRegla, string> = { cumple: "Cumple", falla: "No cumple", no_aplica: "No aplica" };

export const ACCIONES: Record<string, string> = {
  subir: "Subió",
  analizar: "Se analizó",
  revisar: "Revisó",
  comentar: "Comentó",
  exportar: "Exportó",
  descargar: "Descargó",
  ver: "Consultó",
  crear: "Creó",
  editar: "Editó",
  eliminar: "Eliminó",
  login: "Inició sesión",
  login_fallido: "Intento fallido",
  logout: "Cerró sesión",
  cambiar_permisos: "Cambió permisos",
  reuso_refresh: "Sesión sospechosa",
};

export const ENTIDADES: Record<string, string> = {
  contrato: "contrato",
  clausula: "cláusula",
  regla: "regla",
  reporte: "reporte",
  usuario: "usuario",
  cliente: "datos de cliente",
};
