<p align="center">
  <img src="frontend/public/favicon.svg" width="72" alt="Sello P17" />
</p>

<h1 align="center">Contratos</h1>
<p align="center"><b>AI-assisted contract review for Mexican law firms.</b><br/>Un producto de <b>P17</b> · Emiliano Rascón</p>

<p align="center">
  <a href="https://solemnace1.github.io/CONTRATOS-P17/"><b>▶ Live demo</b></a> ·
  <a href="#español">Español</a> ·
  <a href="docs/PRD.md">PRD</a> ·
  <a href="docs/arquitectura.md">Architecture</a>
</p>

<p align="center">
  <img src="docs/capturas/demo.gif" width="92%" alt="Demo: uploading a PDF, the analysis stages, clause risks with the exact sentence highlighted, the firm's rule checklist, search by meaning and the language switch" />
</p>

## Why I built it

I study law and have worked at the Judiciary of the State of Chihuahua. Most of a contract review is reading forty clauses to find the four that matter: the automatic renewal with a 15-day window, the uncapped daily penalty, the courts in another city. Contratos does that first pass and points to the exact sentence, so the lawyer spends their time on judgment, not on reading.

## What it is

Upload a PDF and Contratos splits it into clauses, summarizes each one in plain Spanish, flags risks (high, medium, low) with the exact sentence that causes them, and checks the whole contract against the firm's own rules. The lawyer and the assistant then review clause by clause, leave comments and export a PDF report for the client.

- **Real PDF pipeline**: text extraction with PyMuPDF and **OCR with Tesseract** (Spanish) for scanned pages. Rejects non-PDFs, password-protected and damaged files. Live progress per stage.
- **AI with guardrails**: Claude via *tool use* fills a fixed schema. If the cited "risky sentence" isn't literally in the clause, it's dropped, so nothing invented reaches the lawyer. Without an API key (or if the AI fails) a **rule-based analyzer** takes over.
- **Privacy before AI**: emails, RFC, CURP, CLABE, account numbers and phones are redacted before any text leaves the server. Contract text, clauses, comments and files are **encrypted at rest** (Fernet).
- **Firm rules**: "no contract without early termination", "penalties ≤ 20 %", "≥ 30 days' notice to opt out of renewal", "no non-compete in employment contracts", or any rule in natural language for the AI. Changing a rule re-checks every contract.
- **Hybrid search** across all contracts: literal (accent-insensitive) plus semantic with **pgvector**. *"penalización por salir antes"* finds *"pena convencional por terminación anticipada"*.
- **Review workflow**: reviewed / in doubt per clause, comments, progress bar, contract status updated automatically, optimistic concurrency (409 instead of silent overwrites).
- **PDF report** with risk summary, firm checklist and clause detail.
- **Mexican privacy law (LFPDPPP)**: export or permanently erase everything about a client.
- Same security core as [Expedientes](https://github.com/Solemnace1/EXPEDIENTES-P17): rotating refresh tokens with reuse detection, TOTP 2FA, rate limiting and lockout, per-firm isolation, append-only audit log enforced by a PostgreSQL trigger.

The interface is available in **Spanish and English**. Contract content stays in Spanish, as it was written.

## Stack

| Layer | Tech |
|---|---|
| API | Python 3.12 · FastAPI · SQLAlchemy 2 (async) · Alembic · Pydantic v2 |
| Documents | PyMuPDF · Tesseract OCR (spa) · ReportLab |
| AI | Anthropic Claude (tool use, structured output) · rule-based fallback · local or Voyage embeddings |
| DB | PostgreSQL 16 · pgvector (HNSW) · `unaccent` · `pg_trgm` · audit trigger |
| Web | React 18 · TypeScript · i18n (es/en) · Vite · Tailwind · Radix · React Query · pdf.js |
| Tests | pytest — **67 tests, 96 % coverage** (incl. OCR of a scanned PDF and a fake Claude) · Vitest — Python/TypeScript analyzer parity · Playwright |
| Deploy | API (Docker) on Railway · web on Vercel · demo on GitHub Pages |

## Run it locally

```bash
docker compose up -d --build
docker compose exec api python -m app.cli seed
open http://localhost:5173        # abogado@ejemplo.mx / Demo-Contratos-2026
```

To turn on the AI: `IA_PROVEEDOR=claude ANTHROPIC_API_KEY=sk-ant-… docker compose up -d`. Every variable is documented in [`backend/.env.example`](backend/.env.example).

## The demo

The [live demo](https://solemnace1.github.io/CONTRATOS-P17/) runs **entirely in your browser** and **works with your own PDFs**: pdf.js reads the file and the same rule-based analyzer as the backend (ported to TypeScript and tested for parity) splits and assesses it. Five fictitious sample contracts are preloaded. What the demo doesn't do: OCR of scanned PDFs and the Claude analysis, which need the server.

## Tests

```bash
cd backend && pytest --cov      # pipeline, OCR, AI with a fake Claude, rules, permissions, auth, privacy
cd frontend && npx vitest run   # analyzer parity, translations
```

---

## Español

**Contratos** es el sistema con el que un despacho revisa contratos sin leerlos línea por línea. Subes un PDF y separa las cláusulas, las resume en lenguaje claro, marca los riesgos señalando la frase exacta y compara todo con las reglas del despacho. Tú decides; el sistema te dice dónde mirar.

**[Probar la demo](https://solemnace1.github.io/CONTRATOS-P17/)**: datos ficticios, funciona sin servidor y analiza tus propios PDF. Interfaz en español e inglés.

### Por qué lo construí

Estudio Derecho y he trabajado en el Poder Judicial del Estado de Chihuahua. Revisar un contrato es, casi siempre, leer cuarenta cláusulas para encontrar las cuatro que importan: la renovación automática con 15 días de aviso, la penalización diaria sin tope, los tribunales de otra ciudad. Contratos hace esa primera lectura y señala la frase exacta, para que el abogado use su tiempo en el criterio y no en la lectura.

### Qué resuelve

| Necesidad | Cómo lo resuelve |
|---|---|
| Revisar rápido | Cláusulas separadas, resumidas y ordenadas por riesgo, con la frase problemática resaltada en el texto original. |
| Criterio uniforme | Reglas del despacho que se aplican a cada contrato, con evidencia y liga a la cláusula. |
| PDF escaneados | OCR en español página por página. |
| Encontrar cláusulas | Búsqueda en todos los contratos por palabras o por idea. |
| Trabajo en equipo | Revisada / con duda, comentarios, avance y control de versión. |
| Entregar al cliente | Reporte PDF con resumen de riesgos y lista de verificación. |
| Confidencialidad | Datos personales redactados antes de la IA, cifrado en reposo, bitácora inalterable, derechos ARCO. |

### Roles

| Acción | Abogado | Asistente |
|---|---|---|
| Subir contratos, revisar cláusulas y comentar | ✓ | ✓ |
| Buscar y ver reglas | ✓ | ✓ |
| Eliminar contratos, administrar reglas, exportar reportes | ✓ | — |
| Usuarios, auditoría y datos de clientes (LFPDPPP) | ✓ | — |

La matriz vive en [`backend/app/permisos.py`](backend/app/permisos.py) y se prueba rol por rol.

### Documentación

- [PRD](docs/PRD.md): visión, historias de usuario y criterios de aceptación.
- [Arquitectura](docs/arquitectura.md): flujo del análisis, decisiones, despliegue y seguridad.

### Capturas

| Inicio | Riesgos | Reglas del despacho |
|---|---|---|
| ![Inicio](docs/capturas/inicio.png) | ![Riesgos](docs/capturas/riesgos.png) | ![Reglas](docs/capturas/reglas.png) |

| Búsqueda por idea | Análisis en curso | Celular |
|---|---|---|
| ![Buscar](docs/capturas/buscar.png) | ![Análisis](docs/capturas/analisis.png) | <img src="docs/capturas/riesgos-movil.png" width="220" alt="Riesgos en celular" /> |

---

<p align="center"><b>P17</b> · Emiliano Rascón · Chihuahua, México<br/>Todos los derechos reservados — ver <a href="LICENSE">LICENSE</a>.</p>
