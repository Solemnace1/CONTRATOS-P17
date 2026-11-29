import { useQuery } from "@tanstack/react-query";
import { Check, FileText, Loader2, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, ES_DEMO } from "@/api";
import type { ContratoResumen, Etapa, TipoContrato } from "@/api/tipos";
import { Progreso } from "@/components/contrato";
import { Boton, Campo, Encabezado, Entrada, Hoja, Selector } from "@/components/ui/basicos";
import { bytes } from "@/lib/fechas";
import { t } from "@/lib/idioma";
import { ETAPAS, TIPOS_CONTRATO } from "@/lib/textos";
import { cn } from "@/lib/utils";

const PASOS: Etapa[] = ["leyendo", "extrayendo", "analizando", "reglas", "listo"];

export function Subir() {
  const ir = useNavigate();
  const entrada = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [encima, setEncima] = useState(false);
  const [cliente, setCliente] = useState("");
  const [contraparte, setContraparte] = useState("");
  const [tipo, setTipo] = useState<TipoContrato>("otro");
  const [subida, setSubida] = useState<number | null>(null);
  const [contrato, setContrato] = useState<ContratoResumen | null>(null);
  const [error, setError] = useState("");

  const estado = useQuery({
    queryKey: ["estado", contrato?.id],
    queryFn: () => api.get<ContratoResumen>(`/contratos/${contrato!.id}/estado`),
    enabled: !!contrato,
    refetchInterval: (q) => (q.state.data && ["listo", "error"].includes(q.state.data.etapa) ? false : 700),
  });
  const actual = estado.data ?? contrato;

  function elegir(f: File | undefined) {
    setError("");
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) return setError(t("Solo se aceptan archivos PDF."));
    if (f.size > 25 * 1024 * 1024) return setError(t("El archivo supera 25 MB."));
    setArchivo(f);
    if (!cliente) setCliente("");
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!archivo) return setError(t("Elige un PDF."));
    setError("");
    const fd = new FormData();
    fd.append("archivo", archivo);
    fd.append("cliente", cliente);
    if (contraparte) fd.append("contraparte", contraparte);
    fd.append("tipo", tipo);
    setSubida(0);
    try {
      setContrato(await api.post<ContratoResumen>("/contratos", fd, setSubida));
    } catch (x) {
      setSubida(null);
      setError(x instanceof ApiError ? x.message : t("No se pudo subir el archivo."));
    }
  }

  if (contrato && actual) {
    const iActual = actual.etapa === "ocr" ? 0 : PASOS.indexOf(actual.etapa);
    return (
      <div className="mx-auto max-w-xl">
        <Encabezado titulo={actual.etapa === "listo" ? t("Contrato analizado") : actual.etapa === "error" ? t("No se pudo analizar") : t("Analizando contrato")} detalle={actual.nombre_archivo} />
        <Hoja className="p-6">
          <Progreso valor={actual.etapa === "error" ? 100 : actual.progreso} className="mb-6 h-2.5" />
          <ol className="space-y-3">
            {PASOS.map((p, i) => {
              const hecho = actual.etapa === "listo" || i < iActual;
              const ahora = i === iActual && !["listo", "error"].includes(actual.etapa);
              return (
                <li key={p} className={cn("flex items-center gap-3", !hecho && !ahora && "text-mudo")}>
                  <span className={cn("grid size-6 place-items-center rounded-full border", hecho ? "border-hecho bg-hecho text-white" : ahora ? "border-sello text-sello" : "border-linea")}>
                    {hecho ? <Check className="size-3.5" /> : ahora ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  </span>
                  <span className={cn(ahora && "font-semibold")}>{t(p === "leyendo" && actual.etapa === "ocr" ? ETAPAS.ocr : ETAPAS[p])}</span>
                </li>
              );
            })}
          </ol>
          {actual.etapa === "error" && <p role="alert" className="mt-5 rounded bg-plazo-claro p-3 text-plazo">{actual.error}</p>}
          {actual.etapa === "listo" && (
            <div className="mt-6 flex flex-wrap gap-2">
              <Boton onClick={() => ir(`/contratos/${actual.id}`)}>{t("Ver cláusulas y riesgos")}</Boton>
              <Boton variante="secundario" onClick={() => { setContrato(null); setArchivo(null); setSubida(null); setCliente(""); setContraparte(""); }}>{t("Subir otro")}</Boton>
            </div>
          )}
          {actual.etapa === "error" && (
            <div className="mt-4 flex gap-2">
              <Link to={`/contratos/${actual.id}`} className="font-semibold text-sello hover:underline">{t("Ver el contrato")}</Link>
            </div>
          )}
        </Hoja>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="mx-auto max-w-2xl">
      <Encabezado titulo={t("Subir contrato")} detalle={t("PDF de hasta 25 MB. El análisis tarda menos de un minuto.")} />
      <div
        onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => { e.preventDefault(); setEncima(false); elegir(e.dataTransfer.files[0]); }}
        onClick={() => entrada.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && entrada.current?.click()}
        role="button"
        tabIndex={0}
        aria-label={t("Elegir PDF")}
        className={cn("grid cursor-pointer place-items-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sello",
          encima ? "border-sello bg-sello-claro" : "border-linea bg-papel hover:border-sello/50")}
      >
        {archivo ? (
          <span className="flex items-center gap-3">
            <FileText className="size-8 text-sello" aria-hidden />
            <span className="text-left">
              <span className="block font-semibold">{archivo.name}</span>
              <span className="block text-sm text-mudo">{bytes(archivo.size)}</span>
            </span>
            <button type="button" onClick={(e) => { e.stopPropagation(); setArchivo(null); }} className="ml-2 rounded p-1 text-mudo hover:bg-superficie hover:text-tinta" aria-label={t("Quitar archivo")}><X className="size-4" /></button>
          </span>
        ) : (
          <span>
            <Upload className="mx-auto mb-3 size-8 text-sello" aria-hidden />
            <span className="block font-titulo text-lg font-bold">{t("Arrastra el contrato aquí")}</span>
            <span className="block text-mudo">{t("o toca para elegir un PDF")}</span>
          </span>
        )}
        <input ref={entrada} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => elegir(e.target.files?.[0])} />
      </div>
      {ES_DEMO && (
        <p className="mt-2 text-sm text-mudo">
          {t("¿No tienes uno a la mano? Descarga un ejemplo:")}{" "}
          {["arrendamiento", "servicios", "laboral"].map((x, i) => (
            <span key={x}>{i > 0 && " · "}<a className="font-semibold text-sello hover:underline" href={`${import.meta.env.BASE_URL}ejemplos/${x}.pdf`} download>{t(TIPOS_CONTRATO[x as TipoContrato])}</a></span>
          ))}
        </p>
      )}
      <Hoja className="mt-5 grid gap-4 p-5 sm:grid-cols-2">
        <Campo etiqueta={t("Cliente")} htmlFor="cliente" ayuda={t("A quién representa el despacho en este contrato.")}>
          <Entrada id="cliente" required value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Café La Nogalera" />
        </Campo>
        <Campo etiqueta={t("Contraparte")} htmlFor="contraparte" opcional ayuda={t("Si la dejas vacía, se toma del contrato.")}>
          <Entrada id="contraparte" value={contraparte} onChange={(e) => setContraparte(e.target.value)} />
        </Campo>
        <Campo etiqueta={t("Tipo de contrato")} htmlFor="tipo" ayuda={t("Con “Otro”, se detecta del texto.")}>
          <Selector id="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoContrato)}>
            {Object.entries(TIPOS_CONTRATO).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}
          </Selector>
        </Campo>
      </Hoja>
      {subida !== null && (
        <div className="mt-4">
          <Progreso valor={subida} />
          <p className="mt-1 text-sm text-mudo">{t("Subiendo… {n} %", { n: subida })}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded bg-plazo-claro px-3 py-2 text-plazo">{error}</p>}
      <div className="mt-5 flex justify-end">
        <Boton type="submit" tamano="lg" cargando={subida !== null} disabled={!archivo || !cliente.trim()}>{t("Subir y analizar")}</Boton>
      </div>
    </form>
  );
}
