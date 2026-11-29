import { ChevronDown, Download, FileDown, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api, ApiError } from "@/api";
import type { Clausula, ContratoDetalle, EstadoContrato, EstadoRevision, TipoContrato } from "@/api/tipos";
import { AyudaIA, BORDE_RIESGO, ChipEstado, ChipRevision, ChipRiesgo, IconoResultado, Progreso, TextoConCita } from "@/components/contrato";
import { AreaTexto, Boton, Campo, Cargando, Entrada, Hoja, Selector, Vacio } from "@/components/ui/basicos";
import { ContenidoPestana, Dialogo, ListaPestanas, Pestana, Pestanas } from "@/components/ui/dialogo";
import { analisis } from "@/lib/analisis";
import { useAccion, useContrato } from "@/lib/consultas";
import { fecha, fechaHora } from "@/lib/fechas";
import { t } from "@/lib/idioma";
import { useSesion } from "@/lib/sesion";
import { ESTADOS_CONTRATO, ETAPAS, TIPOS_CLAUSULA, TIPOS_CONTRATO } from "@/lib/textos";
import { cn } from "@/lib/utils";

export function Contrato() {
  const { id = "" } = useParams();
  const [p, setP] = useSearchParams();
  const { data: c, isLoading, error } = useContrato(id);
  if (isLoading) return <Cargando />;
  if (error || !c)
    return <Vacio titulo={t("No encontramos ese contrato")} accion={<Link className="font-semibold text-sello hover:underline" to="/contratos">{t("Ver todos los contratos")}</Link>}>{t("Puede que lo hayan eliminado.")}</Vacio>;
  const pestana = p.get("ver") ?? "clausulas";
  return (
    <>
      <Cabecera c={c} />
      {c.etapa !== "listo" ? (
        <EnProceso c={c} />
      ) : (
        <Pestanas value={pestana} onValueChange={(v) => setP((x) => { x.set("ver", v); x.delete("clausula"); return x; }, { replace: true })}>
          <ListaPestanas>
            <Pestana value="clausulas">{t("Cláusulas")} <span className="text-mudo">{c.clausulas.length}</span></Pestana>
            <Pestana value="riesgos">{t("Riesgos")} <span className="text-mudo">{c.riesgos.alto + c.riesgos.medio + c.riesgos.bajo}</span></Pestana>
            <Pestana value="reglas">{t("Reglas")} {c.reglas.some((r) => r.resultado === "falla") && <span className="text-plazo">{c.reglas.filter((r) => r.resultado === "falla").length}</span>}</Pestana>
            <Pestana value="datos">{t("Datos")}</Pestana>
          </ListaPestanas>
          <ContenidoPestana value="clausulas"><ListaClausulas c={c} clausulas={c.clausulas} /></ContenidoPestana>
          <ContenidoPestana value="riesgos"><Riesgos c={c} /></ContenidoPestana>
          <ContenidoPestana value="reglas"><Reglas c={c} /></ContenidoPestana>
          <ContenidoPestana value="datos"><Datos c={c} /></ContenidoPestana>
        </Pestanas>
      )}
    </>
  );
}

function Cabecera({ c }: { c: ContratoDetalle }) {
  const { puede } = useSesion();
  const ir = useNavigate();
  const [borrar, setBorrar] = useState(false);
  const reintentar = useAccion(() => api.post(`/contratos/${c.id}/reintentar`), "Analizando de nuevo…");
  const eliminar = useAccion(() => api.delete(`/contratos/${c.id}`), "Contrato eliminado.");
  const descargar = async (ruta: string) => {
    try {
      await api.descargar(ruta);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("No se pudo descargar."));
    }
  };
  return (
    <header className="mb-6">
      <Link to="/contratos" className="text-sm font-semibold text-mudo hover:text-tinta">← {t("Contratos")}</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-titulo text-[26px] font-bold leading-tight tracking-[-0.01em] sm:text-[32px]">{c.nombre_archivo.replace(/\.pdf$/i, "")}</h1>
          <p className="mt-1 text-tinta-suave">
            {c.cliente}{c.contraparte && <> {t("con")} {c.contraparte}</>} · {t(TIPOS_CONTRATO[c.tipo])}
            {c.fecha_firma && <> · {t("firmado el {f}", { f: fecha(c.fecha_firma) })}</>}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><ChipEstado c={c} />{c.usado_ocr && <span className="text-sm text-mudo">{t("Leído con OCR")}</span>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" tamano="sm" onClick={() => descargar(`/contratos/${c.id}/original`)}><Download /> {t("PDF original")}</Boton>
          {c.etapa === "listo" && puede("reporte:exportar") && <Boton tamano="sm" onClick={() => descargar(`/contratos/${c.id}/reporte.pdf`)}><FileDown /> {t("Reporte PDF")}</Boton>}
          {c.etapa === "error" && <Boton tamano="sm" cargando={reintentar.isPending} onClick={() => reintentar.mutate(undefined)}><RotateCcw /> {t("Reintentar")}</Boton>}
          {puede("contrato:eliminar") && <Boton variante="fantasma" tamano="sm" aria-label={t("Eliminar contrato")} onClick={() => setBorrar(true)}><Trash2 /></Boton>}
        </div>
      </div>
      {c.etapa === "listo" && c.clausulas.length > 0 && (
        <div className="mt-4 flex max-w-md items-center gap-3">
          <Progreso valor={c.progreso_revision} tono="hecho" className="flex-1" />
          <span className="shrink-0 text-sm text-mudo">{t("{n} % revisado", { n: c.progreso_revision })}</span>
        </div>
      )}
      <Dialogo abierto={borrar} alCambiar={setBorrar} titulo={t("¿Eliminar este contrato?")} descripcion={t("Deja de aparecer en listas y búsquedas. La bitácora conserva el registro.")}>
        <div className="flex justify-end gap-2">
          <Boton variante="secundario" onClick={() => setBorrar(false)}>{t("Cancelar")}</Boton>
          <Boton variante="peligro" cargando={eliminar.isPending} onClick={() => eliminar.mutateAsync(undefined).then(() => ir("/contratos"))}>{t("Eliminar")}</Boton>
        </div>
      </Dialogo>
    </header>
  );
}

function EnProceso({ c }: { c: ContratoDetalle }) {
  if (c.etapa === "error")
    return <Hoja className="max-w-xl p-6"><p className="font-semibold text-plazo">{t("No se pudo analizar este contrato.")}</p><p className="mt-1 text-tinta-suave">{c.error}</p></Hoja>;
  return (
    <Hoja className="max-w-xl p-6">
      <p className="mb-3 font-semibold">{t(ETAPAS[c.etapa])}…</p>
      <Progreso valor={c.progreso} />
      <p className="mt-3 text-sm text-mudo">{t("Puedes salir de esta pantalla; el análisis sigue.")}</p>
    </Hoja>
  );
}

function ListaClausulas({ c, clausulas, vacio }: { c: ContratoDetalle; clausulas: Clausula[]; vacio?: string }) {
  const [p] = useSearchParams();
  const destino = p.get("clausula");
  const [filtro, setFiltro] = useState<"todas" | EstadoRevision>("todas");
  const lista = clausulas.filter((x) => filtro === "todas" || x.estado_revision === filtro);
  useEffect(() => {
    if (destino) document.getElementById(`clausula-${destino}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [destino]);
  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <AyudaIA />
        <Selector className="w-auto" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} aria-label={t("Filtrar por revisión")}>
          <option value="todas">{t("Todas")}</option>
          <option value="pendiente">{t("Pendientes")}</option>
          <option value="con_duda">{t("Con duda")}</option>
          <option value="revisada">{t("Revisadas")}</option>
        </Selector>
      </div>
      {lista.length ? (
        <ol className="space-y-3">{lista.map((x) => <TarjetaClausula key={x.id} c={c} x={x} abierta={destino === x.id} />)}</ol>
      ) : <Vacio titulo={vacio ?? t("Nada con ese filtro")} />}
    </div>
  );
}

function TarjetaClausula({ c, x, abierta }: { c: ContratoDetalle; x: Clausula; abierta?: boolean }) {
  const [ver, setVer] = useState(!!abierta);
  const [comentar, setComentar] = useState(false);
  const [texto, setTexto] = useState("");
  const revisar = useAccion((e: EstadoRevision) => api.put(`/clausulas/${x.id}`, { estado_revision: e, version: x.version }));
  const comentarM = useAccion(() => api.post(`/clausulas/${x.id}/comentarios`, { contenido: texto }), "Comentario agregado.");
  return (
    <li id={`clausula-${x.id}`} className={cn("scroll-mt-20 rounded-md border border-l-4 bg-papel", BORDE_RIESGO[x.riesgo], abierta && "ring-2 ring-sello/40")}>
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="font-titulo text-[17px] font-bold leading-snug">
            <span className="text-mudo">{x.numero}.</span> {x.titulo}
          </h3>
          <span className="flex flex-wrap gap-1.5"><ChipRiesgo r={x.riesgo} /><ChipRevision e={x.estado_revision} /></span>
        </div>
        {normalizado(x.titulo) !== normalizado(TIPOS_CLAUSULA[x.tipo]) && <p className="mt-1 text-sm text-mudo">{t(TIPOS_CLAUSULA[x.tipo])}</p>}
        <p className="mt-2 text-[15px] leading-relaxed">{analisis(x.resumen)}</p>
        {x.explicacion_riesgo && (
          <p className={cn("mt-3 rounded px-3 py-2 text-[15px]", x.riesgo === "alto" ? "bg-plazo-claro text-plazo" : x.riesgo === "medio" ? "bg-aviso-claro text-aviso" : "bg-hecho-claro text-hecho")}>
            {analisis(x.explicacion_riesgo)}
          </p>
        )}
        <button onClick={() => setVer(!ver)} aria-expanded={ver} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-sello hover:underline">
          <ChevronDown className={cn("size-4 transition-transform", ver && "rotate-180")} /> {t(ver ? "Ocultar texto original" : "Ver texto original")}
        </button>
        {ver && <div className="mt-3 border-l-2 border-linea pl-4"><TextoConCita texto={x.texto_original} cita={x.cita_riesgo} /></div>}

        {x.comentarios.length > 0 && (
          <ul className="mt-4 space-y-2 border-t border-linea pt-3">
            {x.comentarios.map((k) => (
              <li key={k.id} className="text-[15px]"><span className="font-semibold">{k.autor.nombre_completo}</span> <span className="text-sm text-mudo">{fechaHora(k.creado_en)}</span><p>{k.contenido}</p></li>
            ))}
          </ul>
        )}
        {comentar && (
          <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); comentarM.mutateAsync(undefined).then(() => { setTexto(""); setComentar(false); }); }}>
            <AreaTexto autoFocus rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={t("Escribe una nota para el equipo")} aria-label={t("Comentario")} />
            <div className="flex gap-2"><Boton tamano="sm" type="submit" disabled={!texto.trim()} cargando={comentarM.isPending}>{t("Comentar")}</Boton><Boton tamano="sm" variante="fantasma" type="button" onClick={() => setComentar(false)}>{t("Cancelar")}</Boton></div>
          </form>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {x.estado_revision !== "revisada" && <Boton tamano="sm" cargando={revisar.isPending && revisar.variables === "revisada"} onClick={() => revisar.mutate("revisada")}>{t("Marcar revisada")}</Boton>}
          {x.estado_revision !== "con_duda" && <Boton tamano="sm" variante="secundario" onClick={() => revisar.mutate("con_duda")}>{t("Tengo duda")}</Boton>}
          {x.estado_revision !== "pendiente" && <Boton tamano="sm" variante="fantasma" onClick={() => revisar.mutate("pendiente")}>{t("Deshacer")}</Boton>}
          {!comentar && <Boton tamano="sm" variante="fantasma" onClick={() => setComentar(true)}><MessageSquare /> {t("Comentar")}</Boton>}
        </div>
      </div>
      <span className="sr-only">{c.nombre_archivo}</span>
    </li>
  );
}

const normalizado = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Riesgos({ c }: { c: ContratoDetalle }) {
  const orden = { alto: 0, medio: 1, bajo: 2, ninguno: 3 };
  const xs = useMemo(() => c.clausulas.filter((x) => x.riesgo !== "ninguno").sort((a, b) => orden[a.riesgo] - orden[b.riesgo] || a.numero - b.numero), [c.clausulas]);
  return (
    <div className="max-w-3xl">
      <dl className="mb-5 flex flex-wrap gap-x-8 gap-y-2">
        {(["alto", "medio", "bajo"] as const).map((r) => (
          <div key={r} className="flex items-baseline gap-2">
            <dd className={cn("font-titulo text-3xl font-bold", r === "alto" ? "text-plazo" : r === "medio" ? "text-aviso" : "text-hecho")}>{c.riesgos[r]}</dd>
            <dt className="text-mudo">{t(r === "alto" ? "riesgo alto" : r === "medio" ? "riesgo medio" : "riesgo bajo")}</dt>
          </div>
        ))}
      </dl>
      {xs.length ? <ol className="space-y-3">{xs.map((x) => <TarjetaClausula key={x.id} c={c} x={x} />)}</ol> : <Vacio titulo={t("No se detectaron riesgos")}>{t("Aun así, revisa el texto completo antes de firmar.")}</Vacio>}
    </div>
  );
}

function Reglas({ c }: { c: ContratoDetalle }) {
  const [, setP] = useSearchParams();
  const num = (id: string | null) => c.clausulas.find((x) => x.id === id)?.numero;
  if (!c.reglas.length)
    return <Vacio titulo={t("Tu despacho aún no tiene reglas")} accion={<Link className="font-semibold text-sello hover:underline" to="/reglas">{t("Crear reglas")}</Link>}>{t("Las reglas revisan cada contrato contra tus criterios.")}</Vacio>;
  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-tinta-suave">{t("Lista de verificación del despacho: cada contrato se compara con tus reglas.")}</p>
      <Hoja className="divide-y divide-linea">
        {c.reglas.map((r) => (
          <div key={r.id} className="grid gap-1 p-4 sm:grid-cols-[130px_1fr]">
            <IconoResultado r={r.resultado} />
            <div>
              <p className="font-semibold">{r.nombre}</p>
              <p className="text-[15px] text-tinta-suave">{r.evidencia ? analisis(r.evidencia) : r.descripcion}</p>
              {r.clausula_id && (
                <button className="mt-1 text-sm font-semibold text-sello hover:underline" onClick={() => setP({ ver: "clausulas", clausula: r.clausula_id! })}>
                  {t("Ir a la cláusula {n}", { n: num(r.clausula_id) ?? "" })}
                </button>
              )}
            </div>
          </div>
        ))}
      </Hoja>
    </div>
  );
}

function Datos({ c }: { c: ContratoDetalle }) {
  const [v, setV] = useState({ cliente: c.cliente, contraparte: c.contraparte ?? "", tipo: c.tipo, estado: c.estado, fecha_firma: c.fecha_firma ?? "", fecha_vencimiento: c.fecha_vencimiento ?? "" });
  const guardar = useAccion(
    () => api.put(`/contratos/${c.id}`, { ...v, contraparte: v.contraparte || null, fecha_firma: v.fecha_firma || null, fecha_vencimiento: v.fecha_vencimiento || null, version: c.version }),
    "Datos guardados.",
  );
  return (
    <form className="max-w-2xl" onSubmit={(e) => { e.preventDefault(); guardar.mutate(undefined); }}>
      <Hoja className="grid gap-4 p-5 sm:grid-cols-2">
        <Campo etiqueta={t("Cliente")} htmlFor="dc"><Entrada id="dc" required value={v.cliente} onChange={(e) => setV({ ...v, cliente: e.target.value })} /></Campo>
        <Campo etiqueta={t("Contraparte")} htmlFor="dp" opcional><Entrada id="dp" value={v.contraparte} onChange={(e) => setV({ ...v, contraparte: e.target.value })} /></Campo>
        <Campo etiqueta={t("Tipo de contrato")} htmlFor="dt" ayuda={t("Al cambiarlo se vuelven a revisar las reglas.")}>
          <Selector id="dt" value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value as TipoContrato })}>{Object.entries(TIPOS_CONTRATO).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}</Selector>
        </Campo>
        <Campo etiqueta={t("Estado")} htmlFor="de">
          <Selector id="de" value={v.estado} onChange={(e) => setV({ ...v, estado: e.target.value as EstadoContrato })}>{Object.entries(ESTADOS_CONTRATO).map(([k, x]) => <option key={k} value={k}>{t(x)}</option>)}</Selector>
        </Campo>
        <Campo etiqueta={t("Fecha de firma")} htmlFor="df" opcional><Entrada id="df" type="date" value={v.fecha_firma} onChange={(e) => setV({ ...v, fecha_firma: e.target.value })} /></Campo>
        <Campo etiqueta={t("Vencimiento")} htmlFor="dv" opcional><Entrada id="dv" type="date" value={v.fecha_vencimiento} onChange={(e) => setV({ ...v, fecha_vencimiento: e.target.value })} /></Campo>
      </Hoja>
      <p className="mt-3 text-sm text-mudo">
        {t("{n} páginas", { n: c.paginas })} · {t(c.analizado_con === "claude" ? "Analizado con IA (Claude)" : "Analizado con reglas, sin IA")} · {t("Subido el {f}", { f: fechaHora(c.creado_en) })}
      </p>
      <div className="mt-4 flex justify-end"><Boton type="submit" cargando={guardar.isPending}>{t("Guardar cambios")}</Boton></div>
    </form>
  );
}
