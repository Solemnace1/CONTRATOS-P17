import { AlertTriangle, CheckCircle2, CircleHelp, CircleMinus, Loader2, XCircle } from "lucide-react";
import type { ContratoResumen, EstadoRevision, ResultadoRegla, Riesgo } from "@/api/tipos";
import { Etiqueta } from "@/components/ui/basicos";
import { t } from "@/lib/idioma";
import { ESTADOS_CONTRATO, ETAPAS, RESULTADOS, REVISION, RIESGOS } from "@/lib/textos";
import { cn } from "@/lib/utils";

export const TONO_RIESGO = { alto: "plazo", medio: "aviso", bajo: "hecho", ninguno: "neutro" } as const;
export const BORDE_RIESGO: Record<Riesgo, string> = { alto: "border-plazo", medio: "border-aviso", bajo: "border-hecho", ninguno: "border-linea" };

export function ChipRiesgo({ r, className }: { r: Riesgo; className?: string }) {
  return (
    <Etiqueta tono={TONO_RIESGO[r]} className={className}>
      {r !== "ninguno" && <AlertTriangle className="size-3" aria-hidden />}
      {t(RIESGOS[r])}
    </Etiqueta>
  );
}

export function ConteoRiesgos({ c }: { c: Pick<ContratoResumen, "riesgos"> }) {
  return (
    <span className="inline-flex gap-1.5">
      {(["alto", "medio", "bajo"] as const).map((r) =>
        c.riesgos[r] ? (
          <Etiqueta key={r} tono={TONO_RIESGO[r]} title={t(RIESGOS[r])}>
            {c.riesgos[r]} {t(r)}
          </Etiqueta>
        ) : null,
      )}
      {!c.riesgos.alto && !c.riesgos.medio && !c.riesgos.bajo && <Etiqueta tono="hecho">{t("Sin riesgos")}</Etiqueta>}
    </span>
  );
}

export function ChipEstado({ c }: { c: Pick<ContratoResumen, "estado" | "etapa"> }) {
  if (c.etapa === "error") return <Etiqueta tono="plazo">{t("Error al analizar")}</Etiqueta>;
  if (c.etapa !== "listo")
    return (
      <Etiqueta tono="sello">
        <Loader2 className="size-3 animate-spin" aria-hidden /> {t(ETAPAS[c.etapa])}
      </Etiqueta>
    );
  const tono = { pendiente: "neutro", en_revision: "aviso", revisado: "hecho", firmado: "sello" } as const;
  return <Etiqueta tono={tono[c.estado]}>{t(ESTADOS_CONTRATO[c.estado])}</Etiqueta>;
}

export function ChipRevision({ e }: { e: EstadoRevision }) {
  const tono = { pendiente: "neutro", revisada: "hecho", con_duda: "aviso" } as const;
  return <Etiqueta tono={tono[e]}>{t(REVISION[e])}</Etiqueta>;
}

export function IconoResultado({ r }: { r: ResultadoRegla }) {
  const I = { cumple: CheckCircle2, falla: XCircle, no_aplica: CircleMinus }[r];
  const color = { cumple: "text-hecho", falla: "text-plazo", no_aplica: "text-mudo" }[r];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-semibold", color)}>
      <I className="size-[18px]" aria-hidden /> {t(RESULTADOS[r])}
    </span>
  );
}

export function Progreso({ valor, className, tono = "sello" }: { valor: number; className?: string; tono?: "sello" | "hecho" }) {
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-linea", className)} role="progressbar" aria-valuenow={valor} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width] duration-500", tono === "hecho" ? "bg-hecho" : "bg-sello")} style={{ width: `${valor}%` }} />
    </div>
  );
}

/** Texto original del contrato, con la frase que causa el riesgo marcada con resaltador. */
export function TextoConCita({ texto, cita }: { texto: string; cita: string | null }) {
  if (!cita) return <p className="texto-contrato">{texto}</p>;
  const i = texto.indexOf(cita);
  if (i < 0) return <p className="texto-contrato">{texto}</p>;
  return (
    <p className="texto-contrato">
      {texto.slice(0, i)}
      <mark className="cita">{cita}</mark>
      {texto.slice(i + cita.length)}
    </p>
  );
}

export function Resaltar({ texto, consulta }: { texto: string; consulta: string }) {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const i = consulta ? norm(texto).indexOf(norm(consulta)) : -1;
  if (i < 0) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, i)}
      <mark className="coincidencia">{texto.slice(i, i + consulta.length)}</mark>
      {texto.slice(i + consulta.length)}
    </>
  );
}

export const AyudaIA = () => (
  <p className="flex items-start gap-2 text-sm text-mudo">
    <CircleHelp className="mt-0.5 size-4 shrink-0" aria-hidden />
    {t("El análisis señala qué revisar; la decisión final siempre es del abogado.")}
  </p>
);
