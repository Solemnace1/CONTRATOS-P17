import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Marco } from "@/components/Marco";
import { Cargando } from "@/components/ui/basicos";
import { t, useIdioma } from "@/lib/idioma";
import { useSesion } from "@/lib/sesion";
import { Auditoria } from "@/pages/Auditoria";
import { Buscar } from "@/pages/Buscar";
import { Configuracion } from "@/pages/Configuracion";
import { Contrato } from "@/pages/Contrato";
import { Contratos } from "@/pages/Contratos";
import { Inicio } from "@/pages/Inicio";
import { Login, Restablecer } from "@/pages/Login";
import { Reglas } from "@/pages/Reglas";
import { Subir } from "@/pages/Subir";

function Protegida({ children, permiso }: { children: React.ReactNode; permiso?: string }) {
  const { usuario, cargando, puede } = useSesion();
  const loc = useLocation();
  if (cargando) return <div className="grid min-h-dvh place-items-center"><Cargando texto={t("Abriendo tu despacho…")} /></div>;
  if (!usuario) return <Navigate to="/entrar" replace state={{ de: loc.pathname }} />;
  if (permiso && !puede(permiso)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  useIdioma();
  return (
    <Routes>
      <Route path="/entrar" element={<Login />} />
      <Route path="/restablecer" element={<Restablecer />} />
      <Route element={<Protegida><Marco /></Protegida>}>
        <Route index element={<Inicio />} />
        <Route path="contratos" element={<Contratos />} />
        <Route path="contratos/:id" element={<Contrato />} />
        <Route path="subir" element={<Subir />} />
        <Route path="buscar" element={<Buscar />} />
        <Route path="reglas" element={<Reglas />} />
        <Route path="auditoria" element={<Protegida permiso="auditoria:ver"><Auditoria /></Protegida>} />
        <Route path="configuracion" element={<Configuracion />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
