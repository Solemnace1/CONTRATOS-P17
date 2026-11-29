// Componentes base al estilo shadcn/ui (Radix + Tailwind + cva), con los tokens de Expedientes.
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/idioma";

export const boton = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sello focus-visible:ring-offset-2 focus-visible:ring-offset-papel disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variante: {
        primario: "bg-sello text-white hover:bg-sello-hondo",
        secundario: "border border-linea bg-superficie text-tinta hover:border-tinta/30 hover:bg-papel",
        fantasma: "text-tinta-suave hover:bg-sello-claro hover:text-sello-hondo",
        peligro: "border border-plazo/30 bg-superficie text-plazo hover:bg-plazo-claro",
        enlace: "h-auto px-0 text-sello underline-offset-4 hover:underline",
      },
      tamano: { md: "h-10 px-4 text-[15px]", sm: "h-8 px-3 text-sm", lg: "h-12 px-5 text-base", icono: "size-10" },
    },
    defaultVariants: { variante: "primario", tamano: "md" },
  },
);

export interface BotonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof boton> {
  cargando?: boolean;
}

export const Boton = React.forwardRef<HTMLButtonElement, BotonProps>(
  ({ className, variante, tamano, cargando, children, disabled, ...props }, ref) => (
    <button ref={ref} className={cn(boton({ variante, tamano }), className)} disabled={disabled || cargando} {...props}>
      {cargando && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  ),
);
Boton.displayName = "Boton";

const campoBase =
  "w-full rounded border border-linea bg-superficie px-3 text-[15px] text-tinta placeholder:text-mudo/70 focus-visible:border-sello focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sello/25 disabled:opacity-60 aria-[invalid=true]:border-plazo";

export const Entrada = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} className={cn(campoBase, "h-10", className)} {...p} />,
);
Entrada.displayName = "Entrada";

export const AreaTexto = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...p }, ref) => <textarea ref={ref} className={cn(campoBase, "min-h-24 py-2 leading-relaxed", className)} {...p} />,
);
AreaTexto.displayName = "AreaTexto";

export const Selector = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...p }, ref) => (
    <select ref={ref} className={cn(campoBase, "h-10 appearance-none pr-9", className)}
      style={{ backgroundRepeat: "no-repeat", backgroundSize: "16px", backgroundPosition: "right 10px center", backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235B6476' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...p}>
      {children}
    </select>
  ),
);
Selector.displayName = "Selector";

export function Campo({ etiqueta, ayuda, error, children, className, htmlFor, opcional }: {
  etiqueta: string;
  ayuda?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
  opcional?: boolean;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-tinta-suave">
        {etiqueta}
        {opcional && <span className="ml-1 font-normal text-mudo">({t("opcional")})</span>}
      </label>
      {children}
      {error ? <p className="text-sm text-plazo">{error}</p> : ayuda ? <p className="text-sm text-mudo">{ayuda}</p> : null}
    </div>
  );
}

const etiqueta = cva("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold leading-none", {
  variants: {
    tono: {
      neutro: "bg-papel text-tinta-suave ring-1 ring-inset ring-linea",
      sello: "bg-sello-claro text-sello-hondo",
      plazo: "bg-plazo-claro text-plazo",
      hecho: "bg-hecho-claro text-hecho",
      aviso: "bg-aviso-claro text-aviso",
      tachado: "bg-papel text-mudo line-through",
    },
  },
  defaultVariants: { tono: "neutro" },
});

export function Etiqueta({ tono, className, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof etiqueta>) {
  return <span className={cn(etiqueta({ tono }), className)} {...p} />;
}

export function Hoja({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-md border border-linea bg-superficie", className)} {...p} />;
}

export function Vacio({ titulo, children, accion }: { titulo: string; children?: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-linea px-6 py-10 text-center">
      <p className="font-titulo text-lg font-semibold text-tinta">{titulo}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-mudo">{children}</p>}
      {accion && <div className="mt-4">{accion}</div>}
    </div>
  );
}

export function Cargando({ texto }: { texto?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-mudo" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {texto ?? t("Cargando…")}
    </div>
  );
}

export function Encabezado({ titulo, children, detalle }: { titulo: string; detalle?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-titulo text-[28px] font-bold leading-tight tracking-[-0.01em] text-tinta sm:text-[32px]">{titulo}</h1>
        {detalle && <p className="mt-1 text-mudo">{detalle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
