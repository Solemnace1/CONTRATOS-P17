import { t } from "@/lib/idioma";

/** Marca: "Contratos" con el sello P17 de su creador. */
export function Marca({ compacta = false }: { compacta?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        aria-hidden
        className="sello-hora grid size-9 shrink-0 place-items-center rounded-[5px] text-[13px] text-sello"
        style={{ transform: "rotate(-1.5deg)" }}
      >
        P17
      </span>
      <span className="leading-none">
        <span className="block font-titulo text-[19px] font-bold tracking-[-0.01em] text-tinta">Contratos</span>
        {!compacta && <span className="mt-1 block text-xs text-mudo">{t("por P17")}</span>}
      </span>
    </span>
  );
}
