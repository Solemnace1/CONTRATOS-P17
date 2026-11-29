# Arquitectura — P17 Contratos

## Vista general

```
Navegador (React)                     API (FastAPI)                              PostgreSQL 16 + pgvector
─────────────────                     ─────────────                              ────────────────────────
Subir PDF ──── multipart + progreso ─▶ valida PDF (firma, cifrado, daño)
                                       guarda el archivo cifrado (Fernet) ───────▶ contrato (en_cola)
Ver etapa ◀─── GET /contratos/{id}/estado (sondeo cada ~1 s)
                                       tarea en segundo plano:
                                        1. leer texto (PyMuPDF) · OCR (Tesseract spa) por página sin texto
                                        2. segmentar cláusulas (PRIMERA., Cláusula 2, 3.-, …)
                                        3. analizar: Claude (tool use, salida estructurada)
                                           └─ si falla o no hay clave: analizador por reglas
                                        4. embeddings (local o Voyage) ───────────▶ clausula.embedding (HNSW)
                                        5. reglas del despacho ───────────────────▶ resultado_regla
Revisar cláusula ── PUT (versión) ────▶ 409 si alguien más la cambió
Buscar ──────────── GET /buscar ──────▶ literal (unaccent + trigram) ∪ semántica (coseno)
```

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| IA | Claude con *tool use*: el modelo llena un esquema (`registrar_analisis`) en lugar de escribir JSON libre. | Salida validable. Si la cita de riesgo no aparece textual en la cláusula, se descarta: nada inventado llega al abogado. |
| Respaldo sin IA | Analizador por reglas en Python con un puerto idéntico en TypeScript (pruebas de paridad). | El sistema funciona sin costo ni clave, y la demo pública usa exactamente la misma lógica. |
| Privacidad | Antes de mandar texto a la IA se redactan correos, RFC, CURP, CLABE, cuentas y teléfonos. | El proveedor de IA nunca ve datos personales identificables. |
| Cifrado | Texto del contrato, cláusulas, comentarios y archivos cifrados con Fernet. El campo de búsqueda guarda solo texto normalizado y redactado. | Un respaldo filtrado no expone contratos. |
| Búsqueda | Híbrida: coincidencia literal sin acentos + similitud vectorial (pgvector, HNSW coseno). | “Penalización por salir antes” encuentra “pena convencional por terminación anticipada”. |
| Procesamiento | Tarea en segundo plano con etapas y progreso en la BD; al reiniciar, `retomar_pendientes()` continúa lo que quedó a medias. | Sin cola externa ni workers extra para un despacho pequeño. |
| Reglas del despacho | Verificaciones estructuradas (`requiere_clausula`, `max_penalizacion_pct`, `aviso_minimo_dias`, …) o lenguaje natural evaluado por la IA. Al cambiar una regla se reevalúan todos los contratos. | Los criterios del despacho viven en un solo lugar y se aplican siempre igual. |
| Auditoría | Tabla de solo inserción protegida por un trigger de PostgreSQL. | Ni la propia aplicación puede editar la bitácora. |
| LFPDPPP | Exportar (ZIP) o borrar definitivamente todo lo de un cliente, con confirmación escrita. | Derechos ARCO del cliente. |

## Despliegue

- **API**: imagen Docker (`backend/Dockerfile`, incluye `tesseract-ocr-spa`) en Railway con volumen en `/app/data/contratos`. Migraciones al arrancar.
- **Base de datos**: PostgreSQL 16 con `vector`, `unaccent` y `pg_trgm` (la migración inicial las crea).
- **Web**: Vercel (`frontend/vercel.json`) o cualquier hosting estático.
- **Demo**: GitHub Pages (`.github/workflows/pages.yml`), sin backend: el servidor simulado corre en el navegador.
- **IA opcional**: `IA_PROVEEDOR=claude` + `ANTHROPIC_API_KEY`. Sin ellas, el sistema usa el analizador por reglas.

## Seguridad

La autenticación es la misma de Expedientes: JWT de 15 minutos en memoria, *refresh* opaco rotatorio en cookie httpOnly con detección de reuso, 2FA TOTP obligatorio para el abogado, límite por IP y bloqueo de cuenta, aislamiento por despacho (IDs ajenos responden 404) y control de versión optimista (409).
