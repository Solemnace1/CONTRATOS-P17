# PRD — P17 Contratos: revisión de contratos con IA

## 1. Visión del producto
P17 Contratos es el sistema que usa un despacho para revisar contratos sin leerlos línea por línea. Subes un contrato en PDF, el sistema extrae las cláusulas clave, las resume en lenguaje claro, marca los riesgos y te dice qué tienes que revisar antes de firmar.

## 2. Usuarios
- **Abogado (dueño):** acceso total. Crea usuarios, elimina documentos, ve la auditoría, exporta reportes, configura las reglas del despacho.
- **Asistente:** sube contratos, revisa resultados, marca cláusulas como revisadas. NO puede eliminar documentos ni cambiar reglas.
- **Cliente (futuro):** solo lectura de sus propios contratos, con enlace temporal. No se implementa en la versión 1, pero la arquitectura debe permitirlo.

## 3. Historias de usuario (con criterios de aceptación)

### HU-01: Subir un contrato y ver sus cláusulas
Como abogado, quiero subir un PDF y ver sus cláusulas extraídas en menos de 1 minuto, para no leer 40 páginas.
Aceptación: subida de PDF de hasta 25 MB; extracción en menos de 60 segundos; cada cláusula muestra título, texto original, resumen en lenguaje claro y nivel de riesgo.

### HU-02: Ver los riesgos marcados
Como abogado, quiero que el sistema me marque lo peligroso: penalizaciones, renovaciones automáticas, plazos cortos y cláusulas de no competencia.
Aceptación: cada riesgo tiene nivel (alto, medio, bajo), explicación en español claro y cita del texto original; los riesgos altos aparecen primero.

### HU-03: Comparar contra las reglas del despacho
Como abogado, quiero que el sistema compare el contrato contra mis reglas, como "ningún contrato sin cláusula de terminación anticipada".
Aceptación: reglas configurables por el abogado; cada regla muestra si se cumple, si falla o si no aplica; el resultado es una lista de verificación.

### HU-04: Marcar cláusulas como revisadas
Como abogado, quiero marcar cada cláusula como revisada y dejar un comentario, para que mi asistente sepa qué falta.
Aceptación: cada cláusula tiene estado (pendiente, revisada, con duda); los comentarios quedan con autor y fecha; el progreso se muestra como porcentaje.

### HU-05: Buscar en contratos anteriores
Como abogado, quiero buscar una frase en todos mis contratos, para ver cómo resolvimos algo antes.
Aceptación: búsqueda por texto en todos los contratos subidos; resultados en menos de 2 segundos; cada resultado muestra el contrato, la cláusula y el contexto.

### HU-06: Exportar el reporte de revisión
Como abogado, quiero un reporte con los riesgos y las cláusulas marcadas, para mandárselo al cliente.
Aceptación: exportación a PDF con portada, resumen de riesgos, detalle de cláusulas y lista de verificación; se genera en menos de 5 segundos.

## 4. Modelo de datos

### Usuario
- id (UUID), nombre_completo, correo (único), contraseña_hash, rol (abogado, asistente), activo, creado_en

### Contrato
- id (UUID), nombre_archivo, cliente, contraparte, tipo (arrendamiento, servicios, compraventa, laboral, confidencialidad, otro), fecha_firma (nullable), fecha_vencimiento (nullable), estado (pendiente, en revisión, revisado, firmado), subido_por, creado_en, actualizado_en

### Clausula
- id (UUID), contrato_id (FK), numero, titulo, texto_original, resumen, tipo (objeto, plazo, pago, penalización, terminación, confidencialidad, renovación, no competencia, otra), riesgo (alto, medio, bajo, ninguno), explicacion_riesgo, estado_revision (pendiente, revisada, con duda), revisada_por (nullable), creado_en

### Regla
- id (UUID), nombre, descripcion, activa, creado_por, creado_en

### ResultadoRegla
- id (UUID), contrato_id (FK), regla_id (FK), resultado (cumple, falla, no aplica), evidencia, creado_en

### Comentario
- id (UUID), clausula_id (FK), autor_id (FK), contenido, creado_en

### Auditoria
- id (UUID), usuario_id (FK), accion, entidad, entidad_id, detalle (JSON), creado_en

## 5. Stack obligatorio
- Backend: Python 3.12, FastAPI, SQLAlchemy 2.0 (async), Alembic, Pydantic v2, PostgreSQL 16
- IA: Claude API o OpenAI para extracción estructurada de cláusulas, con prompts que devuelvan JSON válido; embeddings para la búsqueda semántica
- PDFs: PyMuPDF para extraer texto, con manejo de PDFs escaneados (OCR con Tesseract como respaldo)
- Frontend: React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Query, React Router
- Auth: JWT con access token de 15 minutos y refresh token de 7 días, bcrypt
- Archivos: almacenamiento local con nombres únicos UUID, máximo 25 MB, solo PDF
- Testing: pytest con 80% de cobertura mínima en backend
- Despliegue: backend en Railway, frontend en Vercel

## 6. Endpoints del backend (prefijo /api/v1)
- POST /auth/login, POST /auth/refresh, GET /auth/me
- GET /contratos?estado=&tipo=&buscar=&pagina=&limite=
- POST /contratos (multipart PDF)
- GET /contratos/{id} (incluye cláusulas, resultados de reglas y progreso)
- DELETE /contratos/{id} (solo abogado, borrado lógico)
- GET /contratos/{id}/clausulas
- PUT /clausulas/{id} (cambiar estado de revisión)
- POST /clausulas/{id}/comentarios
- GET /reglas, POST /reglas, PUT /reglas/{id}, DELETE /reglas/{id}
- GET /buscar?q= (búsqueda en todos los contratos)
- GET /contratos/{id}/reporte.pdf (exportación)
- GET /dashboard/resumen (contratos pendientes, riesgos altos esta semana, contratos revisados este mes)

## 7. Frontend: pantallas
1. **Login** — correo y contraseña.
2. **Dashboard** — contratos pendientes, riesgos altos, actividad reciente.
3. **Contratos** — tabla con filtros por estado y tipo, búsqueda, botón de subir contrato.
4. **Detalle de contrato** — pestañas: Cláusulas, Riesgos, Reglas, Progreso. Cada cláusula expandible con texto original, resumen y riesgo.
5. **Subir contrato** — arrastrar y soltar PDF, con barra de progreso y estado de extracción.
6. **Reglas** — lista de reglas del despacho, crear, editar y activar o desactivar.
7. **Búsqueda** — buscador general con resultados por contrato y cláusula.
8. **Configuración** — perfil, cambio de contraseña, gestión de usuarios.

## 8. Diseño y experiencia
- Paleta: fondo blanco, texto gris oscuro, acento azul marino (#1e3a5f), riesgo alto en rojo, medio en ámbar, bajo en verde.
- El resumen de cada cláusula debe leerse en menos de 10 segundos.
- Los riesgos altos siempre aparecen primero, con su explicación en español claro, nunca con jerga técnica.
- La IA nunca decide por el abogado: cada resultado dice "revisar" y el abogado marca la decisión final.
- Subida con barra de progreso real y estado de extracción ("leyendo PDF", "extrayendo cláusulas", "analizando riesgos").
- Responsive y usable en celular.

## 9. Seguridad y cumplimiento
- Ley Federal de Protección de Datos Personales (LFPDPPP): aviso de privacidad, datos de clientes solo visibles para el despacho, botón para exportar y eliminar datos de un cliente.
- Los PDFs se procesan y se guardan cifrados en reposo. La IA solo recibe el texto necesario, nunca datos de clientes fuera del contrato.
- Auditoría completa: quién subió, revisó, descargó o eliminó qué, y cuándo.
- Rate limiting en login: máximo 5 intentos por minuto por IP.
- HTTPS obligatorio en producción.

## 10. Calidad y entrega
- README con descripción, stack, cómo correr en local con 3 comandos, variables de entorno, y enlace a la demo.
- Archivo .env.example con todas las variables, incluyendo la llave de la API de IA.
- Migraciones de Alembic para todas las tablas.
- Seed con 5 contratos de ejemplo realistas (arrendamiento, servicios, compraventa, laboral y confidencialidad), con cláusulas y riesgos ya extraídos.
- Video demo de 3 minutos: subir un contrato, ver cláusulas y riesgos, marcar como revisadas, comparar contra reglas, buscar en contratos anteriores y exportar el reporte.
- Criterio de lanzamiento: el flujo completo funciona en producción y un abogado lo usa una semana con contratos reales sin errores bloqueantes.

## 11. Roadmap (después de la versión 1)
- V2: comparación de dos versiones del mismo contrato, con diferencias marcadas.
- V2: plantillas de contratos del despacho.
- V3: extracción de fechas clave al calendario, conectado con P17 Expedientes.
- V3: app móvil con notificaciones push.

