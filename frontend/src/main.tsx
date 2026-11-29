import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { ApiError, ES_DEMO } from "@/api";
import { App } from "@/App";
import { ProveedorSesion } from "@/lib/sesion";
import "@/estilos.css";

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: (n, e) => !(e instanceof ApiError && e.estado < 500 && e.estado > 0) && n < 2,
      refetchOnWindowFocus: true,
    },
  },
});

// GitHub Pages no reescribe rutas: la demo usa HashRouter. Producción usa rutas limpias.
const Router = ES_DEMO ? HashRouter : BrowserRouter;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <Router>
        <ProveedorSesion>
          <App />
        </ProveedorSesion>
      </Router>
      <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: "inherit" } }} />
    </QueryClientProvider>
  </StrictMode>,
);
