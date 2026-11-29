import * as D from "@radix-ui/react-dialog";
import * as T from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/idioma";

export function Dialogo({ abierto, alCambiar, titulo, descripcion, children, ancho = "max-w-lg" }: {
  abierto: boolean;
  alCambiar: (v: boolean) => void;
  titulo: string;
  descripcion?: string;
  children: React.ReactNode;
  ancho?: string;
}) {
  return (
    <D.Root open={abierto} onOpenChange={alCambiar}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-tinta/40 data-[state=open]:animate-[aparecer_150ms_ease-out]" />
        <D.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-lg border border-linea bg-superficie p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-hoja",
            "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-[8vh] sm:w-full sm:-translate-x-1/2 sm:rounded-lg sm:p-6",
            "data-[state=open]:animate-[subir_200ms_ease-out]",
            ancho,
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <D.Title className="font-titulo text-xl font-bold text-tinta">{titulo}</D.Title>
              {descripcion ? (
                <D.Description className="mt-1 text-mudo">{descripcion}</D.Description>
              ) : (
                <D.Description className="sr-only">{titulo}</D.Description>
              )}
            </div>
            <D.Close className="-mr-2 -mt-1 rounded p-2 text-mudo hover:bg-papel hover:text-tinta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sello" aria-label={t("Cerrar")}>
              <X className="size-5" />
            </D.Close>
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export const Pestanas = T.Root;

export function ListaPestanas({ className, ...p }: React.ComponentProps<typeof T.List>) {
  return (
    <T.List
      className={cn("-mx-4 flex gap-1 overflow-x-auto border-b border-linea px-4 [scrollbar-width:none] sm:mx-0 sm:px-0", className)}
      {...p}
    />
  );
}

export function Pestana({ className, ...p }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        "relative shrink-0 px-3 py-2.5 text-[15px] font-semibold text-mudo transition-colors hover:text-tinta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sello",
        "data-[state=active]:text-sello data-[state=active]:after:absolute data-[state=active]:after:inset-x-2 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-sello",
        className,
      )}
      {...p}
    />
  );
}

export const ContenidoPestana = ({ className, ...p }: React.ComponentProps<typeof T.Content>) => (
  <T.Content className={cn("pt-5 focus-visible:outline-none", className)} {...p} />
);
