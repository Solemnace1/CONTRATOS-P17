// Tipos que reflejan los esquemas de la API (backend/app/schemas.py).

export type Rol = "abogado" | "asistente";
export type TipoContrato = "arrendamiento" | "servicios" | "compraventa" | "laboral" | "confidencialidad" | "otro";
export type EstadoContrato = "pendiente" | "en_revision" | "revisado" | "firmado";
export type Etapa = "en_cola" | "leyendo" | "ocr" | "extrayendo" | "analizando" | "reglas" | "listo" | "error";
export type TipoClausula =
  | "objeto"
  | "plazo"
  | "pago"
  | "penalizacion"
  | "terminacion"
  | "confidencialidad"
  | "renovacion"
  | "no_competencia"
  | "otra";
export type Riesgo = "alto" | "medio" | "bajo" | "ninguno";
export type EstadoRevision = "pendiente" | "revisada" | "con_duda";
export type ResultadoRegla = "cumple" | "falla" | "no_aplica";

export interface Pagina<T> {
  elementos: T[];
  total: number;
  pagina: number;
  limite: number;
}

export interface Token {
  access_token: string;
  expira_en_segundos: number;
  debe_configurar_2fa: boolean;
}

export interface Usuario {
  id: string;
  nombre_completo: string;
  correo: string;
  rol: Rol;
  activo: boolean;
  totp_activo: boolean;
  ultimo_login: string | null;
  preferencias_alertas: Record<string, boolean>;
}

export interface Sesion {
  id: string;
  creado_en: string;
  expira_en: string;
  ip: string | null;
  user_agent: string | null;
  actual: boolean;
}

export interface ConteoRiesgos {
  alto: number;
  medio: number;
  bajo: number;
}

export interface ContratoResumen {
  id: string;
  nombre_archivo: string;
  cliente: string;
  contraparte: string | null;
  tipo: TipoContrato;
  fecha_firma: string | null;
  fecha_vencimiento: string | null;
  estado: EstadoContrato;
  etapa: Etapa;
  progreso: number;
  error: string | null;
  paginas: number;
  creado_en: string;
  actualizado_en: string;
  version: number;
  riesgos: ConteoRiesgos;
  revisadas: number;
  total_clausulas: number;
}

export interface Comentario {
  id: string;
  autor: { id: string; nombre_completo: string };
  contenido: string;
  creado_en: string;
}

export interface Clausula {
  id: string;
  contrato_id: string;
  numero: number;
  titulo: string;
  texto_original: string;
  resumen: string;
  tipo: TipoClausula;
  riesgo: Riesgo;
  explicacion_riesgo: string | null;
  cita_riesgo: string | null;
  estado_revision: EstadoRevision;
  revisada_por: string | null;
  revisada_en: string | null;
  version: number;
  comentarios: Comentario[];
}

export interface ResultadoReglaSalida {
  id: string;
  regla_id: string;
  nombre: string;
  descripcion: string;
  resultado: ResultadoRegla;
  evidencia: string | null;
  clausula_id: string | null;
}

export interface ContratoDetalle extends ContratoResumen {
  usado_ocr: boolean;
  analizado_con: string | null;
  clausulas: Clausula[];
  reglas: ResultadoReglaSalida[];
  progreso_revision: number;
}

export type Verificacion =
  | { tipo: "requiere_clausula"; clausula: TipoClausula }
  | { tipo: "prohibe_clausula"; clausula: TipoClausula; contratos?: TipoContrato[] }
  | { tipo: "max_penalizacion_pct"; valor: number }
  | { tipo: "aviso_minimo_dias"; valor: number }
  | { tipo: "requiere_texto"; patron: string };

export interface Regla {
  id: string;
  nombre: string;
  descripcion: string;
  verificacion: Verificacion | null;
  activa: boolean;
  version: number;
  creado_en: string;
}

export interface ResultadoBusqueda {
  contrato_id: string;
  contrato: string;
  cliente: string;
  clausula_id: string;
  clausula_numero: number;
  clausula_titulo: string;
  fragmento: string;
  puntaje: number;
}

export interface Resumen {
  contratos_pendientes: number;
  en_proceso: number;
  riesgos_altos_semana: number;
  revisados_mes: number;
  clausulas_por_revisar: number;
}

export interface Actividad {
  fecha: string;
  accion: string;
  entidad: string;
  contrato_id: string | null;
  contrato: string | null;
  usuario: string | null;
}

export interface RegistroAuditoria {
  id: string;
  usuario_id: string | null;
  accion: string;
  entidad: string;
  entidad_id: string | null;
  expediente_id: string | null;
  detalle: Record<string, unknown>;
  ip: string | null;
  creado_en: string;
}

export interface ErrorApi {
  codigo: string;
  mensaje: string;
  detalle: unknown;
}
