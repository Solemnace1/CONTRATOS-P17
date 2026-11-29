import { t } from "@/lib/idioma";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/api";
import type { Pagina, RegistroAuditoria } from "@/api/tipos";
import { Boton, Cargando, Encabezado, Hoja, Selector } from "@/components/ui/basicos";
import { useUsuarios } from "@/lib/consultas";
import { fechaHora } from "@/lib/fechas";
import { ACCIONES, ENTIDADES } from "@/lib/textos";

export function Auditoria() {
  const [accion, setAccion] = useState("");
  const [usuarioId, setUsuarioId] = useState("");
  const [pagina, setPagina] = useState(1);
  const { data: usuarios } = useUsuarios();
  const { data, isLoading } = useQuery({
    queryKey: ["auditoria", accion, usuarioId, pagina],
    queryFn: () => api.get<Pagina<RegistroAuditoria>>("/auditoria", { accion, usuario_id: usuarioId, pagina, limite: 30 }),
    placeholderData: keepPreviousData,
  });
  const nombre = (id: string | null) => usuarios?.find((u) => u.id === id)?.nombre_completo ?? t(id ? "Usuario" : "El sistema");
  const paginas = data ? Math.ceil(data.total / 30) : 1;

  return (
    <>
      <Encabezado titulo={t("Auditoría")} detalle={t("Bitácora inalterable de cada consulta, cambio y descarga. Solo la ve el abogado titular.")} />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <h2 className="mr-auto font-titulo text-xl font-bold">{t("Bitácora")}</h2>
        <Selector className="w-auto" value={usuarioId} onChange={(e) => { setUsuarioId(e.target.value); setPagina(1); }} aria-label={t("Usuario")}>
          <option value="">{t("Todos los usuarios")}</option>
          {usuarios?.map((u) => <option key={u.id} value={u.id}>{u.nombre_completo}</option>)}
        </Selector>
        <Selector className="w-auto" value={accion} onChange={(e) => { setAccion(e.target.value); setPagina(1); }} aria-label={t("Acción")}>
          <option value="">{t("Todas las acciones")}</option>
          {Object.entries(ACCIONES).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}
        </Selector>
      </div>
      {isLoading ? <Cargando /> : (
        <Hoja className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-linea bg-papel text-sm text-mudo">
              <tr><th className="px-4 py-2 font-semibold">{t("Cuándo")}</th><th className="px-4 py-2 font-semibold">{t("Quién")}</th><th className="px-4 py-2 font-semibold">{t("Qué")}</th><th className="px-4 py-2 font-semibold">{t("Dónde")}</th></tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {data?.elementos.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-tinta-suave">{fechaHora(r.creado_en)}</td>
                  <td className="px-4 py-2.5">{nombre(r.usuario_id)}</td>
                  <td className="px-4 py-2.5"><span className={r.accion === "login_fallido" || r.accion === "reuso_refresh" ? "font-semibold text-plazo" : ""}>{t(ACCIONES[r.accion] ?? r.accion)}</span> <span className="text-mudo">{t(ENTIDADES[r.entidad] ?? r.entidad)}</span></td>
                  <td className="px-4 py-2.5">{r.expediente_id ? <Link className="text-sello hover:underline" to={`/contratos/${r.expediente_id}`}>{t("Ver contrato")}</Link> : <span className="text-mudo">{r.ip ?? "—"}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data?.elementos.length && <p className="p-6 text-center text-mudo">{t("Sin registros con esos filtros.")}</p>}
        </Hoja>
      )}
      {paginas > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <Boton tamano="sm" variante="secundario" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>{t("Anterior")}</Boton>
          <span className="text-sm text-mudo">{t("Página {a} de {b}", { a: pagina, b: paginas })}</span>
          <Boton tamano="sm" variante="secundario" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>{t("Siguiente")}</Boton>
        </div>
      )}
    </>
  );
}
