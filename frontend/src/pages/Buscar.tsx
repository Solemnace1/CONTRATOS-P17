import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "@/api";
import type { ResultadoBusqueda } from "@/api/tipos";
import { Resaltar } from "@/components/contrato";
import { Cargando, Encabezado, Vacio } from "@/components/ui/basicos";
import { t } from "@/lib/idioma";

const EJEMPLOS = ["penalización por terminación anticipada", "renovación automática", "no competencia", "confidencialidad", "intereses moratorios"];

export function Buscar() {
  const [p, setP] = useSearchParams();
  const q = p.get("q") ?? "";
  const [texto, setTexto] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => texto.trim() !== q && setP(texto.trim() ? { q: texto.trim() } : {}, { replace: true }), 300);
    return () => clearTimeout(id);
  }, [texto, q, setP]);
  const { data, isFetching } = useQuery({ queryKey: ["buscar", q], queryFn: () => api.get<ResultadoBusqueda[]>("/buscar", { q }), enabled: q.length >= 2 });

  return (
    <div className="max-w-3xl">
      <Encabezado titulo={t("Buscar en todos los contratos")} detalle={t("Encuentra cláusulas por palabras o por idea: “penalización por salir antes” también encuentra “pena convencional por terminación anticipada”.")} />
      <label className="relative block">
        <span className="sr-only">{t("Buscar")}</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-mudo" aria-hidden />
        <input autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={t("Escribe una cláusula, un concepto o una frase")}
          className="h-14 w-full rounded-md border border-linea bg-superficie pl-12 pr-4 text-[17px] focus-visible:border-sello focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sello/25" />
      </label>
      {!q && (
        <div className="mt-4 flex flex-wrap gap-2">
          {EJEMPLOS.map((e) => <button key={e} onClick={() => setTexto(e)} className="rounded-full border border-linea px-3 py-1 text-sm text-tinta-suave hover:border-sello hover:text-sello">{e}</button>)}
        </div>
      )}
      <div className="mt-6">
        {q.length >= 2 && isFetching && !data ? <Cargando /> : q.length >= 2 && data && !data.length ? (
          <Vacio titulo={t("Nada coincide con “{q}”", { q })}>{t("Prueba con otras palabras o una idea más general.")}</Vacio>
        ) : data?.length && q ? (
          <>
            <p className="mb-2 text-sm text-mudo">{t("{n} cláusulas encontradas", { n: data.length })}</p>
            <ul className="divide-y divide-linea border-y border-linea">
              {data.map((r) => (
                <li key={r.clausula_id}>
                  <Link to={`/contratos/${r.contrato_id}?ver=clausulas&clausula=${r.clausula_id}`} className="block py-4 hover:bg-papel sm:px-2">
                    <span className="block font-semibold"><span className="text-mudo">{r.clausula_numero}.</span> <Resaltar texto={r.clausula_titulo} consulta={q} /></span>
                    <span className="block text-sm text-mudo">{r.contrato.replace(/\.pdf$/i, "")} · {r.cliente}{r.puntaje < 1 && ` · ${t("coincide por idea")}`}</span>
                    <span className="texto-contrato mt-1.5 block text-[15px] text-tinta-suave"><Resaltar texto={r.fragmento} consulta={q} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
