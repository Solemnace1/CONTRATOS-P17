import { Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChipEstado, ConteoRiesgos, Progreso } from "@/components/contrato";
import { Boton, Cargando, Encabezado, Entrada, Hoja, Selector, Vacio } from "@/components/ui/basicos";
import { useContratos } from "@/lib/consultas";
import { fecha } from "@/lib/fechas";
import { t } from "@/lib/idioma";
import { ESTADOS_CONTRATO, TIPOS_CONTRATO } from "@/lib/textos";

const LIMITE = 15;

export function Contratos() {
  const [p, setP] = useSearchParams();
  const [texto, setTexto] = useState(p.get("buscar") ?? "");
  const f = { estado: p.get("estado") ?? "", tipo: p.get("tipo") ?? "", buscar: p.get("buscar") ?? "", pagina: Number(p.get("pagina") ?? 1) };
  const { data, isLoading, isFetching } = useContratos({ ...f, limite: LIMITE });
  const poner = (k: string, v: string) => {
    const n = new URLSearchParams(p);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== "pagina") n.delete("pagina");
    setP(n, { replace: true });
  };
  useEffect(() => {
    const id = setTimeout(() => texto !== f.buscar && poner("buscar", texto), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto]);
  const paginas = data ? Math.max(1, Math.ceil(data.total / LIMITE)) : 1;

  return (
    <>
      <Encabezado titulo={t("Contratos")} detalle={data ? t("{n} en total", { n: data.total }) : undefined}>
        <Link to="/subir" className="inline-flex h-10 items-center gap-2 rounded bg-sello px-4 font-semibold text-white hover:bg-sello-hondo">
          <Upload className="size-4" /> {t("Subir contrato")}
        </Link>
      </Encabezado>
      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_190px_220px]">
        <Entrada placeholder={t("Buscar por cliente, contraparte o archivo")} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label={t("Buscar contratos")} />
        <Selector value={f.estado} onChange={(e) => poner("estado", e.target.value)} aria-label={t("Estado")}>
          <option value="">{t("Todos los estados")}</option>
          {Object.entries(ESTADOS_CONTRATO).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}
        </Selector>
        <Selector value={f.tipo} onChange={(e) => poner("tipo", e.target.value)} aria-label={t("Tipo")}>
          <option value="">{t("Todos los tipos")}</option>
          {Object.entries(TIPOS_CONTRATO).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}
        </Selector>
      </div>
      {isLoading ? <Cargando /> : !data?.elementos.length ? (
        <Vacio titulo={f.buscar ? t("Nada coincide con “{q}”", { q: f.buscar }) : t("Aún no hay contratos aquí")}
          accion={<Link to="/subir" className="font-semibold text-sello hover:underline">{t("Subir contrato")}</Link>}>
          {t("Cambia los filtros o sube el primero.")}
        </Vacio>
      ) : (
        <>
          <Hoja className={`hidden overflow-hidden md:block ${isFetching ? "opacity-80" : ""}`}>
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-linea bg-papel text-sm text-mudo">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{t("Contrato")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("Riesgos")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("Revisión")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("Estado")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("Firma")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linea">
                {data.elementos.map((c) => (
                  <tr key={c.id} className="hover:bg-sello-claro/40">
                    <td className="max-w-[340px] px-4 py-3">
                      <Link to={`/contratos/${c.id}`} className="block truncate font-semibold text-tinta hover:text-sello hover:underline">{c.nombre_archivo.replace(/\.pdf$/i, "")}</Link>
                      <span className="block truncate text-sm text-mudo">{c.cliente}{c.contraparte && <> · {c.contraparte}</>} · {t(TIPOS_CONTRATO[c.tipo])}</span>
                    </td>
                    <td className="px-4 py-3">{c.etapa === "listo" ? <ConteoRiesgos c={c} /> : <span className="text-mudo">—</span>}</td>
                    <td className="w-40 px-4 py-3">
                      {c.total_clausulas ? (
                        <>
                          <Progreso valor={Math.round((100 * c.revisadas) / c.total_clausulas)} tono="hecho" />
                          <span className="text-xs text-mudo">{c.revisadas}/{c.total_clausulas}</span>
                        </>
                      ) : <span className="text-mudo">—</span>}
                    </td>
                    <td className="px-4 py-3"><ChipEstado c={c} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-tinta-suave">{c.fecha_firma ? fecha(c.fecha_firma) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Hoja>
          <ul className="divide-y divide-linea border-y border-linea md:hidden">
            {data.elementos.map((c) => (
              <li key={c.id}>
                <Link to={`/contratos/${c.id}`} className="block space-y-1.5 py-3 active:bg-sello-claro">
                  <span className="block font-semibold">{c.nombre_archivo.replace(/\.pdf$/i, "")}</span>
                  <span className="block text-sm text-mudo">{c.cliente} · {t(TIPOS_CONTRATO[c.tipo])}</span>
                  <span className="flex flex-wrap gap-2"><ChipEstado c={c} />{c.etapa === "listo" && <ConteoRiesgos c={c} />}</span>
                </Link>
              </li>
            ))}
          </ul>
          {paginas > 1 && (
            <nav className="mt-4 flex items-center justify-between" aria-label={t("Paginación")}>
              <Boton variante="secundario" tamano="sm" disabled={f.pagina <= 1} onClick={() => poner("pagina", String(f.pagina - 1))}>{t("Anterior")}</Boton>
              <span className="text-sm text-mudo">{t("Página {a} de {b}", { a: f.pagina, b: paginas })}</span>
              <Boton variante="secundario" tamano="sm" disabled={f.pagina >= paginas} onClick={() => poner("pagina", String(f.pagina + 1))}>{t("Siguiente")}</Boton>
            </nav>
          )}
        </>
      )}
    </>
  );
}
