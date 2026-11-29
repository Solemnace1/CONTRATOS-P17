import { Cliente, ES_DEMO, transporteHttp } from "./cliente";
import { transporteDemo } from "@/demo/servidor";

/** Instancia única del cliente. En modo demo usa el servidor simulado en el navegador. */
export const api = new Cliente(ES_DEMO ? transporteDemo : transporteHttp);
export { ApiError, ES_DEMO } from "./cliente";
