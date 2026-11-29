import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/api";
import type { Actividad, ContratoDetalle, ContratoResumen, Pagina, Regla, Resumen, Usuario } from "@/api/tipos";
import { t } from "@/lib/idioma";

export const useResumen = () => useQuery({ queryKey: ["resumen"], queryFn: () => api.get<Resumen>("/dashboard/resumen") });
export const useActividad = () => useQuery({ queryKey: ["actividad"], queryFn: () => api.get<Actividad[]>("/dashboard/actividad") });

export const useContratos = (f: Record<string, string | number | undefined>) =>
  useQuery({
    queryKey: ["contratos", f],
    queryFn: () => api.get<Pagina<ContratoResumen>>("/contratos", f),
    placeholderData: keepPreviousData,
    // Mientras haya contratos analizándose, la lista se actualiza sola.
    refetchInterval: (q) => (q.state.data?.elementos.some((c) => !["listo", "error"].includes(c.etapa)) ? 1500 : false),
  });

export const useContrato = (id: string) =>
  useQuery({
    queryKey: ["contrato", id],
    queryFn: () => api.get<ContratoDetalle>(`/contratos/${id}`),
    refetchInterval: (q) => (q.state.data && !["listo", "error"].includes(q.state.data.etapa) ? 1200 : false),
  });

export const useReglas = () => useQuery({ queryKey: ["reglas"], queryFn: () => api.get<Regla[]>("/reglas") });
export const useUsuarios = (activo = true) => useQuery({ queryKey: ["usuarios"], queryFn: () => api.get<Usuario[]>("/usuarios"), enabled: activo });

export function useAccion<V, R = unknown>(fn: (v: V) => Promise<R>, ok?: string | ((r: R) => string)) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      for (const k of ["resumen", "actividad", "contratos", "contrato", "reglas", "usuarios", "clientes"]) qc.invalidateQueries({ queryKey: [k] });
      if (ok) toast.success(t(typeof ok === "function" ? ok(r) : ok));
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t("Ocurrió un error inesperado.")),
  });
}
