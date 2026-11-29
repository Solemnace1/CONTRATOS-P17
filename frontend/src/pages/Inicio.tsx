import { Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { ChipEstado, ConteoRiesgos, Progreso } from "@/components/contrato";
import { Cargando, Vacio } from "@/components/ui/basicos";
import { useActividad, useContratos, useResumen } from "@/lib/consultas";
import { fechaHora } from "@/lib/fechas";
import { t } from "@/lib/idioma";
import { useSesion } from "@/lib/sesion";
import { ACCIONES, TIPOS_CONTRATO } from "@/lib/textos";

export function Inicio() {
  const { usuario } = useSesion();
  const resumen = useResumen();
  const pendientes = useContratos({ limite: 50 });
  const actividad = useActividad();
  const nombre = usuario?.nombre_completo.replace(/^Lic\.\s*/, "").split(" ")[0] ?? "";
  if (resumen.isLoading || pendientes.isLoading) return <Cargando />;
  const r = resumen.data!;
  const porRevisar = (pendientes.data?.elementos ?? [])
    .filter((c) => c.etapa !== "listo" || ["pendiente", "en_revision"].includes(c.estado))
    .sort((a, b) => b.riesgos.alto - a.riesgos.alto || b.riesgos.medio - a.riesgos.medio);

  return (
    <div className="grid gap-10 xl:grid-cols-[1fr_300px]">
      <div className="min-w-0">
        <p className="text-mudo">{t("Hola, {nombre}.", { nombre })}</p>
        <h1 className="font-titulo text-[32px] font-bold leading-tight tracking-[-0.015em] sm:text-[38px]">
          {r.contratos_pendientes === 0
            ? t("No tienes contratos por revisar")
            : r.contratos_pendientes === 1
              ? t("Tienes 1 contrato por revisar")
              : t("Tienes {n} contratos por revisar", { n: r.contratos_pendientes })}
        </h1>
        {r.clausulas_por_revisar > 0 && (
          <p className="mt-1 text-tinta-suave">{t("{n} cláusulas con riesgo alto o medio siguen sin revisar.", { n: r.clausulas_por_revisar })}</p>
        )}
        <Link to="/subir" className="mt-5 inline-flex h-11 items-center gap-2 rounded bg-sello px-5 font-semibold text-white hover:bg-sello-hondo">
          <Upload className="size-4" /> {t("Subir contrato")}
        </Link>

        <section className="mt-9" aria-labelledby="t-pend">
          <h2 id="t-pend" className="mb-2 font-titulo text-lg font-bold">{t("Por revisar, lo más riesgoso primero")}</h2>
          {porRevisar.length ? (
            <ul className="divide-y divide-linea border-y border-linea">
              {porRevisar.map((c) => (
                <li key={c.id}>
                  <Link to={`/contratos/${c.id}`} className="grid gap-x-6 gap-y-2 py-4 hover:bg-papel sm:grid-cols-[1fr_auto] sm:px-2">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{c.nombre_archivo.replace(/\.pdf$/i, "")}</span>
                      <span className="block text-sm text-mudo">{c.cliente} · {t(TIPOS_CONTRATO[c.tipo])}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 sm:justify-end">
                      {c.etapa === "listo" ? <ConteoRiesgos c={c} /> : <ChipEstado c={c} />}
                    </span>
                    {c.etapa === "listo" && c.total_clausulas > 0 && (
                      <span className="flex items-center gap-3 sm:col-span-2">
                        <Progreso valor={Math.round((100 * c.revisadas) / c.total_clausulas)} tono="hecho" className="max-w-56 flex-1" />
                        <span className="text-sm text-mudo">{t("{a} de {b} cláusulas revisadas", { a: c.revisadas, b: c.total_clausulas })}</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Vacio titulo={t("Todo revisado")}>{t("Sube un contrato para empezar una revisión nueva.")}</Vacio>
          )}
        </section>
      </div>

      <aside className="space-y-8 xl:border-l xl:border-linea xl:pl-8">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
          <Cifra n={r.riesgos_altos_semana} t={t("riesgos altos esta semana")} alerta={r.riesgos_altos_semana > 0} />
          <Cifra n={r.revisados_mes} t={t("contratos revisados este mes")} />
          <Cifra n={r.en_proceso} t={t("analizándose ahora")} />
        </dl>
        <section>
          <h2 className="mb-2 font-titulo text-lg font-bold">{t("Actividad reciente")}</h2>
          <ul className="space-y-3 text-[15px]">
            {actividad.data?.map((a, i) => (
              <li key={i}>
                <span className="font-semibold">{a.usuario ?? t("El sistema")}</span> {t(ACCIONES[a.accion] ?? a.accion).toLowerCase()}{" "}
                {a.contrato_id && a.contrato ? <Link className="text-sello hover:underline" to={`/contratos/${a.contrato_id}`}>{a.contrato.replace(/\.pdf$/i, "")}</Link> : null}
                <span className="block text-sm text-mudo">{fechaHora(a.fecha)}</span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function Cifra({ n, t: texto, alerta }: { n: number; t: string; alerta?: boolean }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-1 text-sm text-mudo">{texto}</dt>
      <dd className={`font-titulo text-[32px] font-bold leading-none ${alerta ? "text-plazo" : "text-tinta"}`}>{n}</dd>
    </div>
  );
}
