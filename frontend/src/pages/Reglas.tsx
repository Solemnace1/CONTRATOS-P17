import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "@/api";
import type { Regla, TipoClausula, TipoContrato, Verificacion } from "@/api/tipos";
import { AreaTexto, Boton, Campo, Cargando, Encabezado, Entrada, Etiqueta, Hoja, Selector, Vacio } from "@/components/ui/basicos";
import { Dialogo } from "@/components/ui/dialogo";
import { useAccion, useReglas } from "@/lib/consultas";
import { t } from "@/lib/idioma";
import { useSesion } from "@/lib/sesion";
import { TIPOS_CLAUSULA, TIPOS_CONTRATO } from "@/lib/textos";

type TipoV = Verificacion["tipo"] | "natural";
const TIPOS_V: Record<TipoV, string> = {
  requiere_clausula: "Debe tener una cláusula de cierto tipo",
  prohibe_clausula: "No debe tener una cláusula de cierto tipo",
  max_penalizacion_pct: "Penalización máxima (%)",
  aviso_minimo_dias: "Aviso mínimo para no renovar (días)",
  requiere_texto: "Debe contener un texto",
  natural: "Solo en lenguaje natural (la revisa la IA)",
};

export function describir(v: Verificacion | null): string {
  if (!v) return t("La revisa la IA a partir de la descripción.");
  switch (v.tipo) {
    case "requiere_clausula": return t("Debe tener cláusula de {x}.", { x: t(TIPOS_CLAUSULA[v.clausula]).toLowerCase() });
    case "prohibe_clausula": return t("No debe tener cláusula de {x}", { x: t(TIPOS_CLAUSULA[v.clausula]).toLowerCase() }) + (v.contratos?.length ? ` ${t("en contratos de tipo {x}", { x: v.contratos.map((c) => t(TIPOS_CONTRATO[c]).toLowerCase()).join(", ") })}.` : ".");
    case "max_penalizacion_pct": return t("Penalizaciones de hasta {n} %.", { n: v.valor });
    case "aviso_minimo_dias": return t("Al menos {n} días de aviso para no renovar.", { n: v.valor });
    case "requiere_texto": return t("Debe contener: {x}", { x: v.patron });
  }
}

export function Reglas() {
  const { puede } = useSesion();
  const { data, isLoading } = useReglas();
  const [editar, setEditar] = useState<Regla | "nueva" | null>(null);
  const [borrar, setBorrar] = useState<Regla | null>(null);
  const activar = useAccion((r: Regla) => api.put(`/reglas/${r.id}`, { activa: !r.activa, version: r.version }), "Regla actualizada. Se están revisando de nuevo los contratos.");
  const eliminar = useAccion((r: Regla) => api.delete(`/reglas/${r.id}`), "Regla eliminada.");
  const admin = puede("regla:administrar");
  return (
    <div className="max-w-3xl">
      <Encabezado titulo={t("Reglas del despacho")} detalle={t("Cada contrato se compara con estas reglas. Cuando cambias una, se revisan de nuevo todos.")}>
        {admin && <Boton onClick={() => setEditar("nueva")}><Plus /> {t("Nueva regla")}</Boton>}
      </Encabezado>
      {isLoading ? <Cargando /> : !data?.length ? (
        <Vacio titulo={t("Aún no hay reglas")}>{t("Escribe tus criterios: por ejemplo, “ningún contrato sin cláusula de terminación”.")}</Vacio>
      ) : (
        <Hoja className="divide-y divide-linea">
          {data.map((r) => (
            <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.nombre} {!r.activa && <Etiqueta className="ml-1">{t("Pausada")}</Etiqueta>} {!r.verificacion && <Etiqueta tono="sello" className="ml-1">{t("IA")}</Etiqueta>}</p>
                <p className="text-[15px] text-tinta-suave">{r.descripcion}</p>
                <p className="mt-1 text-sm text-mudo">{describir(r.verificacion)}</p>
              </div>
              {admin && (
                <div className="flex gap-1">
                  <Boton tamano="sm" variante="secundario" onClick={() => activar.mutate(r)}>{t(r.activa ? "Pausar" : "Activar")}</Boton>
                  <Boton tamano="sm" variante="fantasma" aria-label={t("Editar")} onClick={() => setEditar(r)}><Pencil /></Boton>
                  <Boton tamano="sm" variante="fantasma" aria-label={t("Eliminar")} onClick={() => setBorrar(r)}><Trash2 /></Boton>
                </div>
              )}
            </div>
          ))}
        </Hoja>
      )}
      {!admin && <p className="mt-3 text-sm text-mudo">{t("Solo el abogado titular puede cambiar las reglas.")}</p>}
      {editar && <Editor regla={editar === "nueva" ? null : editar} cerrar={() => setEditar(null)} />}
      <Dialogo abierto={!!borrar} alCambiar={(v) => !v && setBorrar(null)} titulo={t("¿Eliminar la regla?")} descripcion={borrar?.nombre}>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={() => setBorrar(null)}>{t("Cancelar")}</Boton>
          <Boton variante="peligro" onClick={() => eliminar.mutateAsync(borrar!).then(() => setBorrar(null))}>{t("Eliminar")}</Boton>
        </div>
      </Dialogo>
    </div>
  );
}

function Editor({ regla, cerrar }: { regla: Regla | null; cerrar: () => void }) {
  const v0 = regla?.verificacion;
  const [nombre, setNombre] = useState(regla?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(regla?.descripcion ?? "");
  const [tipo, setTipo] = useState<TipoV>(v0?.tipo ?? "requiere_clausula");
  const [clausula, setClausula] = useState<TipoClausula>(v0 && "clausula" in v0 ? v0.clausula : "terminacion");
  const [valor, setValor] = useState(v0 && "valor" in v0 ? String(v0.valor) : "");
  const [patron, setPatron] = useState(v0?.tipo === "requiere_texto" ? v0.patron : "");
  const [contratos, setContratos] = useState<TipoContrato[]>(v0?.tipo === "prohibe_clausula" ? v0.contratos ?? [] : []);
  const [error, setError] = useState("");

  const verificacion = (): Verificacion | null => {
    switch (tipo) {
      case "natural": return null;
      case "requiere_clausula": return { tipo, clausula };
      case "prohibe_clausula": return { tipo, clausula, ...(contratos.length ? { contratos } : {}) };
      case "max_penalizacion_pct":
      case "aviso_minimo_dias": return { tipo, valor: Number(valor) };
      case "requiere_texto": return { tipo, patron };
    }
  };
  const guardar = useAccion(
    () => {
      const cuerpo = { nombre, descripcion, verificacion: verificacion() };
      return regla ? api.put(`/reglas/${regla.id}`, { ...cuerpo, version: regla.version }) : api.post("/reglas", cuerpo);
    },
    regla ? "Regla guardada. Se están revisando de nuevo los contratos." : "Regla creada. Se están revisando todos los contratos.",
  );
  return (
    <Dialogo abierto alCambiar={(v) => !v && cerrar()} titulo={t(regla ? "Editar regla" : "Nueva regla")}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(""); guardar.mutateAsync(undefined).then(cerrar).catch((x) => setError(x instanceof ApiError ? x.message : "")); }}>
        <Campo etiqueta={t("Nombre")} htmlFor="rn"><Entrada id="rn" required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t("Terminación anticipada obligatoria")} /></Campo>
        <Campo etiqueta={t("Descripción")} htmlFor="rd" ayuda={t("Escríbela como se la explicarías a un pasante.")}>
          <AreaTexto id="rd" required rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </Campo>
        <Campo etiqueta={t("Cómo se verifica")} htmlFor="rt">
          <Selector id="rt" value={tipo} onChange={(e) => setTipo(e.target.value as TipoV)}>{Object.entries(TIPOS_V).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}</Selector>
        </Campo>
        {(tipo === "requiere_clausula" || tipo === "prohibe_clausula") && (
          <Campo etiqueta={t("Tipo de cláusula")} htmlFor="rc">
            <Selector id="rc" value={clausula} onChange={(e) => setClausula(e.target.value as TipoClausula)}>{Object.entries(TIPOS_CLAUSULA).filter(([k]) => k !== "otra").map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}</Selector>
          </Campo>
        )}
        {tipo === "prohibe_clausula" && (
          <fieldset>
            <legend className="mb-1 text-[15px] font-semibold">{t("Solo en estos contratos")} <span className="font-normal text-mudo">({t("vacío = todos")})</span></legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {Object.entries(TIPOS_CONTRATO).filter(([k]) => k !== "otro").map(([k, x]) => (
                <label key={k} className="flex items-center gap-2 text-[15px]">
                  <input type="checkbox" className="size-4 accent-sello" checked={contratos.includes(k as TipoContrato)} onChange={(e) => setContratos(e.target.checked ? [...contratos, k as TipoContrato] : contratos.filter((c) => c !== k))} /> {t(x)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {(tipo === "max_penalizacion_pct" || tipo === "aviso_minimo_dias") && (
          <Campo etiqueta={t(tipo === "max_penalizacion_pct" ? "Porcentaje máximo" : "Días mínimos")} htmlFor="rv">
            <Entrada id="rv" type="number" min={1} required value={valor} onChange={(e) => setValor(e.target.value)} />
          </Campo>
        )}
        {tipo === "requiere_texto" && (
          <Campo etiqueta={t("Texto o patrón")} htmlFor="rp" ayuda={t("Sin importar acentos ni mayúsculas. Ejemplo: tribunales .{0,40}chihuahua")}>
            <Entrada id="rp" required value={patron} onChange={(e) => setPatron(e.target.value)} />
          </Campo>
        )}
        {tipo === "natural" && <p className="rounded bg-sello-claro p-3 text-sm text-sello-hondo">{t("Con la API de Claude, la IA lee la descripción y revisa cada contrato. En la demo aparece como “No aplica”.")}</p>}
        {error && <p role="alert" className="text-plazo">{error}</p>}
        <div className="flex justify-end gap-2"><Boton type="button" variante="secundario" onClick={cerrar}>{t("Cancelar")}</Boton><Boton type="submit" cargando={guardar.isPending}>{t("Guardar regla")}</Boton></div>
      </form>
    </Dialogo>
  );
}
