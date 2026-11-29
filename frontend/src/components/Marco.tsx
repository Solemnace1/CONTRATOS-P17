import { FileStack, Gauge, ListChecks, LogOut, Menu, Search, Settings, ShieldCheck, Upload } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { ES_DEMO } from "@/api";
import { Marca } from "@/components/Marca";
import { Dialogo } from "@/components/ui/dialogo";
import { SelectorIdioma, t } from "@/lib/idioma";
import { useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

const NAV = [
  { a: "/", t: "Inicio", i: Gauge, fin: true },
  { a: "/contratos", t: "Contratos", i: FileStack },
  { a: "/subir", t: "Subir", i: Upload },
  { a: "/buscar", t: "Buscar", i: Search },
  { a: "/reglas", t: "Reglas", i: ListChecks },
  { a: "/auditoria", t: "Auditoría", i: ShieldCheck, permiso: "auditoria:ver" },
  { a: "/configuracion", t: "Configuración", i: Settings },
];

export function Marco() {
  const { usuario, salir, puede } = useSesion();
  const [mas, setMas] = useState(false);
  const nav = NAV.filter((n) => !n.permiso || puede(n.permiso));
  return (
    <div className="min-h-dvh bg-superficie lg:grid lg:grid-cols-[240px_1fr]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-sello focus:px-3 focus:py-2 focus:text-white">
        {t("Saltar al contenido")}
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-linea bg-papel lg:flex">
        <Link to="/" className="px-5 pb-5 pt-5">
          <Marca />
        </Link>
        <nav className="flex-1 space-y-0.5 px-3" aria-label={t("Principal")}>
          {nav.map((n) => (
            <NavLink key={n.a} to={n.a} end={n.fin}
              className={({ isActive }) => cn("flex items-center gap-3 rounded px-3 py-2 font-semibold text-tinta-suave hover:bg-superficie", isActive && "bg-sello text-white hover:bg-sello")}>
              <n.i className="size-[18px]" aria-hidden /> {t(n.t)}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-linea p-4">
          <p className="truncate font-semibold">{usuario?.nombre_completo}</p>
          <p className="text-sm capitalize text-mudo">{t(usuario?.rol ?? "")}</p>
          <button onClick={salir} className="mt-3 flex items-center gap-2 text-sm font-semibold text-mudo hover:text-tinta">
            <LogOut className="size-4" /> {t("Cerrar sesión")}
          </button>
          <SelectorIdioma className="mt-3" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {ES_DEMO && (
          <div className="border-b border-aviso/20 bg-aviso-claro px-4 py-2 text-sm text-aviso lg:px-10">
            {t("Demo con datos ficticios: sube cualquier PDF y se analiza aquí mismo, en tu navegador. Lo que cambies se guarda solo en este navegador.")}
          </div>
        )}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-linea bg-superficie/95 px-4 backdrop-blur lg:hidden">
          <Link to="/" aria-label={t("Ir al inicio")}>
            <Marca compacta />
          </Link>
          <Link to="/buscar" className="rounded p-2 text-tinta-suave hover:bg-papel" aria-label={t("Buscar")}>
            <Search className="size-5" />
          </Link>
        </header>
        <main id="contenido" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          <Outlet />
        </main>
        <footer className="hidden border-t border-linea px-10 py-4 text-sm text-mudo lg:block">
          {t("Contratos es un producto de")} <span className="font-semibold text-tinta-suave">P17</span> · Emiliano Rascón
        </footer>
      </div>

      <nav aria-label={t("Principal")} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-linea bg-superficie pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.slice(0, 4).map((n) => (
          <NavLink key={n.a} to={n.a} end={n.fin} className={({ isActive }) => cn("flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-mudo", isActive && "text-sello")}>
            <n.i className="size-[22px]" aria-hidden /> {t(n.t)}
          </NavLink>
        ))}
        <button onClick={() => setMas(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-mudo">
          <Menu className="size-[22px]" aria-hidden /> {t("Más")}
        </button>
      </nav>
      <Dialogo abierto={mas} alCambiar={setMas} titulo={usuario?.nombre_completo ?? t("Menú")} descripcion={`${t("Rol")}: ${t(usuario?.rol ?? "")}`}>
        <div className="-mx-2 space-y-0.5">
          {nav.slice(4).map((n) => (
            <NavLink key={n.a} to={n.a} onClick={() => setMas(false)} className="flex items-center gap-3 rounded px-3 py-3 font-semibold hover:bg-papel">
              <n.i className="size-5 text-mudo" /> {t(n.t)}
            </NavLink>
          ))}
          <button onClick={salir} className="flex w-full items-center gap-3 rounded px-3 py-3 font-semibold hover:bg-papel">
            <LogOut className="size-5 text-mudo" /> {t("Cerrar sesión")}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-linea pt-4">
          <p className="text-sm text-mudo">{t("Contratos es un producto de")} P17 · Emiliano Rascón</p>
          <SelectorIdioma />
        </div>
      </Dialogo>
    </div>
  );
}
