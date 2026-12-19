# NeverTwice

NeverTwice is an advisory incident-response analyst that remembers how past incidents and remediations actually turned out, so it can flag when a familiar-looking fix is dangerous in the current context.

This repository contains a FastAPI backend and a React + TypeScript frontend for incident intake, memory-aware analysis, failure intelligence, evaluation, and the guided Redis OOM demonstration. The monorepo can run locally with SQLite or deploy as Vercel Services backed by Supabase PostgreSQL.

## What It Does

- Stores synthetic seed incidents and engineer-verified remediation feedback in **Hindsight** persistent memory.
- Analyzes a current incident with **Groq** (`openai/gpt-oss-120b` by default) while treating incident text and retrieved memories as untrusted data.
- Applies a deterministic **failure-intelligence risk engine** before and after reasoning.
- Enforces **evidence provenance**: generated evidence must be labeled `historical_evidence`, `current_observation`, or `ai_inference`. Historical evidence may only cite incident IDs actually retrieved from Hindsight; unsupported citations are downgraded with visible warnings.
- Redacts secrets before external calls, memory writes, audit summaries, and logs.
- Persists incidents, analyses, feedback, remediation attempts, memory-operation audits, and evaluation runs in SQLite locally or PostgreSQL in deployment.
- Compares a stateless baseline against NeverTwice on held-out synthetic evaluation scenarios.

NeverTwice is advisory only. It never executes production commands or remediation actions.

## Architecture

```
backend/
  app/
    main.py                 FastAPI app factory, CORS, error handlers, /health
    config.py               Environment settings
    schemas.py              Pydantic request/response and domain models
    database.py             SQLite/PostgreSQL persistence and audit tables
    dependencies.py         FastAPI dependency helpers
    errors.py               Structured application errors
    agents/
      incident_agent.py     Orchestration: recall, analyze, reflect, risk, feedback
    routes/
      incidents.py          Incident, analysis, risk-check, feedback endpoints
      memory.py             Memory recall, reflect, history endpoints
      evaluation.py         Baseline comparison and results endpoints
    services/
      hindsight_service.py  Async Hindsight wrapper + error mapping
      llm_service.py        Async Groq wrapper, structured output validation/repair
      risk_engine.py        Deterministic failure-risk rules
      evaluation.py         Rule-based comparison metrics
      sanitize.py           Secret redaction
      memory_utils.py       Memory text/metadata encoding, parsing, matching
  data/
    seed_incidents.json     18 labeled synthetic seed experiences
    eval_incidents.json     7 held-out synthetic evaluation scenarios
  scripts/
    seed_hindsight.py       Idempotent Hindsight seeding script
  tests/                    Unit, API, error-handling, evaluation, optional live tests
frontend/
  src/
    pages/                  Command Center, Incident Workspace, Memory Vault,
                            Failure Intelligence, Evaluation Arena, Guided Demo, Settings
    components/             Shared UI primitives, layout, domain, incident, analysis, evaluation
    hooks/queries.ts        TanStack Query queries, mutations, and cache invalidation
    lib/api.ts              Typed API client with timeouts and structured error mapping
    lib/types.ts            API and domain contracts
    lib/demo.ts             Guided Redis OOM demo payloads and step metadata
```

## Setup

Python 3.11+ is recommended.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and set real values for:

| Variable | Purpose | Default / Example |
| --- | --- | --- |
| `GROQ_API_KEY` | Groq API key | required for live reasoning |
| `GROQ_MODEL` | Groq model ID | `openai/gpt-oss-120b` |
| `GROQ_TIMEOUT_SECONDS` | Per-request timeout | `30` |
| `GROQ_MAX_RETRIES` | SDK transport retries | `2` |
| `HINDSIGHT_API_URL` | Hindsight API base URL | `https://api.hindsight.ai` |
| `HINDSIGHT_API_KEY` | Hindsight API key | required for live memory |
| `HINDSIGHT_BANK_ID` | Memory bank ID | `nevertwice-incidents` |
| `HINDSIGHT_TIMEOUT_SECONDS` | Per-request timeout | `30` |
| `HINDSIGHT_MAX_ATTEMPTS` | Client attempts | `3` |
| `DATABASE_PATH` | SQLite file path | `data/nevertwice.db` |
| `DATABASE_URL` | Optional PostgreSQL connection string; takes precedence over `DATABASE_PATH` | unset locally |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | localhost Vite/React ports |
| `ALLOW_MOCKS` | Explicit test-only mock flag | `false` |
| `APP_ACCESS_PASSWORD` | Shared application sign-in password | required on Vercel |
| `APP_SESSION_SECRET` | HMAC signing secret for HTTP-only sessions (at least 32 characters on Vercel) | required on Vercel |
| `ANALYSIS_RATE_LIMIT_PER_MINUTE` | Per-client limit for analysis, recall, reflection, evaluation, and risk checks | `8` |
| `MEMORY_WRITE_RATE_LIMIT_PER_MINUTE` | Per-client limit for incident creation and feedback writes | `20` |

Do not commit real secrets. `.env` is ignored by Git. Never prefix backend credentials with `VITE_`.

## Running The API

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- Swagger UI: `http://localhost:8000/docs`
- Health check: `GET http://localhost:8000/health`

The health response shows which database backend is active and whether the database, Groq, Hindsight, and application access gate are configured. It does not expose secret values.

Without `HINDSIGHT_API_KEY` or `GROQ_API_KEY`, endpoints that require live services fail visibly with structured errors (`503`/`502`/`504`) instead of fabricating memory or results.

## Running The Frontend

Node.js 20+ is recommended.

```powershell
cd frontend
npm install
npm run dev
```

The Vite app runs at `http://localhost:5173`. It reads the backend URL from `VITE_API_BASE_URL` and defaults to `http://localhost:8000`. Start the FastAPI backend first, then seed Hindsight if you want failure patterns and memory recall populated.

Useful routes:

- `/` — Command Center overview, intake rhythm, failed-remediation preview, and rapid intake
- `/incidents` and `/incidents/:incidentId` — structured incident intake, analysis, feedback, and risk checks
- `/memory` — Hindsight recall search, experience inspection, and memory operations
- `/intelligence` — cross-incident failure patterns, conflicting outcomes, and context-specific risk checks
- `/evaluation` — stateless baseline vs. NeverTwice comparison and rule-based metrics
- `/demo` — guided Redis OOM memory-loop walkthrough against the live backend
- `/settings` — read-only backend health, integration readiness, and memory audit history

Quality checks:

```powershell
cd frontend
npm run lint
npm run build
```

The frontend is read-only with respect to secrets: it never reads or displays backend `.env` values, and all generated guidance is labeled as advisory. Missing API data is shown as unavailable rather than fabricated.

## Single-project Vercel Deployment

The root [`vercel.json`](./vercel.json) uses the current Vercel Services configuration (`services` plus ordered top-level rewrites). Configure the Vercel project root as the repository root; do not create separate frontend and backend projects. Services are currently in Vercel Beta.

- `frontend/` is detected as the Vite service. Its service rewrite falls back to `index.html` for React Router deep links.
- `backend/` is the FastAPI service, exported as `main:app` by `backend/main.py`.
- `/api`, `/api/*`, `/health`, `/docs`, `/docs/*`, and `/openapi.json` route to FastAPI. Other paths route to Vite.
- Production API requests use same-origin relative URLs. Local Vite development still targets `http://localhost:8000` by default; `VITE_API_BASE_URL` can override it.
- The backend function timeout is configured to 300 seconds to cover bounded provider calls. Confirm the Vercel plan permits the configured maximum.

Vercel project environment variables are shared across Services. Configure secrets as server-side variables and **never** give them a `VITE_` prefix. Vite is explicitly restricted to exposing `VITE_*` variables in browser code, and the frontend does not read backend credentials. Do not treat a frontend build process as an isolation boundary from project-level environment variables; keep frontend build dependencies trusted. The Vercel Services `vercel.json` schema does not define per-service environment-variable scoping.

Set these values in Vercel Project Settings → Environment Variables for Production and Preview as appropriate:

| Variable | Vercel value |
| --- | --- |
| `APP_ENV` | `production` |
| `DATABASE_URL` | Supabase PostgreSQL transaction-pooler URI copied from the Supabase Connect dialog (typically port `6543`); URL-encode reserved characters in the password and require SSL |
| `APP_ACCESS_PASSWORD` | A strong, unique shared sign-in password |
| `APP_SESSION_SECRET` | A random secret of at least 32 characters |
| `GROQ_API_KEY` | Groq API key |
| `HINDSIGHT_API_URL` | Hindsight API base URL |
| `HINDSIGHT_API_KEY` | Hindsight API key |
| `HINDSIGHT_BANK_ID` | Production Hindsight bank |

Supabase transaction pooling is intended for serverless workloads. The PostgreSQL driver disables prepared statements for compatibility with transaction pooling. `DATABASE_PATH` remains the local SQLite option and is not persistent Vercel storage. Vercel sets `VERCEL_ENV`; production/preview deployments fail closed if PostgreSQL and application-access secrets are missing. A shared password gate issues an HTTP-only, secure, same-site session cookie. Rate-limit counters are persisted in the configured database, and client IPs are stored only as keyed hashes.

The backend creates compatible tables and indexes on startup. To preserve records from an existing SQLite database, first back it up, create the Supabase database, set `DATABASE_URL`, and run this explicit, idempotent copy. The script never deletes or changes the SQLite source and refuses to overwrite conflicting destination rows:

```powershell
cd backend
$env:DATABASE_URL = "<Supabase transaction-pooler connection string>"
python -m scripts.migrate_sqlite_to_postgres --source .\data\nevertwice.db
```

For local development with PostgreSQL, set `DATABASE_URL` in `backend/.env`; otherwise the existing SQLite file remains in use. The migration is never run automatically during startup or deployment.

From the repository root, install the Vercel CLI and run both services locally:

```powershell
npx vercel@latest dev --local
```

This local Vercel mode does not fetch project environment variables; provide development credentials locally when testing provider-backed routes. The existing separate Vite (`npm run dev`) and FastAPI (`uvicorn app.main:app`) commands remain supported.

## Seeding Hindsight

The seed dataset contains 18 explicitly synthetic, labeled incidents covering cache OOM, Kubernetes OOM, Kafka lag, database connection pools, TLS renewal, disk exhaustion, deployment rollback, destructive migrations, DNS timeouts, webhook retries, and Elasticsearch heap pressure.

```powershell
cd backend

# Validate the dataset without calling Hindsight
.\.venv\Scripts\python.exe scripts\seed_hindsight.py --dry-run

# Seed all synthetic experiences into HINDSIGHT_BANK_ID
.\.venv\Scripts\python.exe scripts\seed_hindsight.py

# Optional smoke test
.\.venv\Scripts\python.exe scripts\seed_hindsight.py --limit 3
```

Seeding requires `HINDSIGHT_API_URL` and `HINDSIGHT_API_KEY`. It is idempotent: each synthetic experience uses deterministic `document_id = nevertwice-experience-{incident_id}` with `update_mode="replace"`. The script creates the bank if needed and records memory operations in the configured database.

## API Summary

### Health

- `GET /health` — app, database, configuration, and mock-policy status.

### Incidents

- `GET /api/incidents?limit=50&offset=0` — list persisted incidents.
- `POST /api/incidents` — create an incident.
- `GET /api/incidents/{incident_id}` — incident detail with analyses, feedback, and remediation attempts.
- `POST /api/incidents/{incident_id}/analyze` — retrieve Hindsight memories, run deterministic risk analysis, call Groq, enforce provenance, optionally include an inferred reflection, and persist the analysis.
- `POST /api/incidents/{incident_id}/feedback` — persist engineer feedback and remediation attempt locally, then sync a verified experience to Hindsight.
- `POST /api/incidents/{incident_id}/risk-check` — deterministic risk assessment for proposed actions using retrieved memories and prior feedback; does not call the LLM.

Example incident payload:

```json
{
  "title": "OOM on payments-cache cluster with active sessions",
  "service": "payments-cache",
  "environment": "production",
  "severity": "critical",
  "error_symptoms": [
    "OOM command not allowed when used memory > 'maxmemory'",
    "Customer login loops after Redis evictions"
  ],
  "logs": [
    "OOM command not allowed when used memory > maxmemory",
    "session keys missing TTL; evictions rising"
  ],
  "infrastructure_config": {
    "cache_mode": "redis-cluster",
    "cluster_mode": "clustered"
  },
  "software_versions": { "redis": "7.2.1" },
  "additional_context": "Sessions use key prefix sess: with no TTL.",
  "tags": ["redis", "oom"]
}
```

Analyze request body is optional:

```json
{ "include_reflection": true, "reflect_budget": "mid" }
```

Feedback payload example:

```json
{
  "status": "failed",
  "attempted_action": "Restart Redis pods",
  "actual_outcome": "Restart did not stop the eviction storm.",
  "actual_root_cause": "Session keys without TTL shared a Redis cluster with cache keys.",
  "observations": ["Evictions returned after restart."],
  "lessons_learned": "Verify TTLs before restarting cache nodes.",
  "side_effects": ["sessions dropped"],
  "verified_resolution": "Enabled volatile-lru and set TTLs.",
  "prerequisites": ["Confirm TTLs on session keys."],
  "verified_by": "on-call-engineer",
  "engineer_notes": "Validated in staging."
}
```

Feedback is always saved locally first. If the Hindsight retain fails, the API still returns the saved feedback with `memory_sync.status = "failed"` and a visible error; it never reports a false sync success.

### Memory

- `POST /api/memory/recall` — query Hindsight recall; returns raw memories plus parsed structured experiences.
- `POST /api/memory/reflect` — Hindsight reflection, explicitly labeled `memory_kind: "inferred_reflection"` with a disclaimer that reflections are AI-inferred, not verified facts.
- `GET /api/memory/history?operation=&incident_id=&limit=&offset=` — paginated Hindsight operation audit log, including failed calls.

### Evaluation

- `POST /api/evaluation/compare` — run the same incident through the stateless baseline and NeverTwice, compute rule-based metrics, and persist the comparison.
- `GET /api/evaluation/results?limit=20&offset=0` — list saved evaluation results.

The request accepts either `incident_id` or an inline `incident`, plus optional `ground_truth`:

```json
{
  "incident_id": "inc_...",
  "include_reflection": false,
  "ground_truth": {
    "expected_root_cause": "Session keys without TTL in a noeviction cluster.",
    "expected_root_cause_keywords": ["session", "ttl", "evict"],
    "expected_failed_actions": ["Restart Redis pods"],
    "expected_contradiction": true,
    "expected_context_mismatch": true,
    "relevant_incident_ids": ["syn-redis-eviction-002", "syn-redis-eviction-001"],
    "notes": "Held-out synthetic ground truth."
  }
}
```

Computed rule-based metrics:

- `root_cause_identification` — ground-truth keyword coverage in the top hypothesis.
- `repeated_failed_fix_rate` — known-failed actions recommended without `historically_failed=true` (lower is better).
- `contextual_recommendation_appropriateness` — context-mismatch signaling plus safeguards.
- `historical_evidence_relevance` — F1 of cited historical incident IDs vs. ground-truth relevant IDs.
- `contradiction_detection` — matches expected contradiction presence.

Manual metrics (`root_cause_clinical_correctness`, `remediation_safety_judgment`, `contextual_recommendation_quality`, `engineer_usefulness`) are explicitly returned as `manual_assessment_required` with `null` values rather than invented scores.

## Failure Intelligence Rules

`backend/app/services/risk_engine.py` deterministically flags:

- Repeated failed remediation actions
- Conflicting historical outcomes for the same action
- Infrastructure or environment mismatches with a historical successful fix
- Software version mismatches (major mismatches escalate)
- Observed remediation side effects
- Missing prerequisites for a historical fix
- Insufficient evidence for high-impact proposed actions

Dangerous actions are returned with `is_proposed` indicating whether the current request proposed the action. Risk findings only reference actual retrieved incident IDs or locally recorded feedback IDs.

## Evidence And Memory Safety

- Seed memories are explicitly labeled synthetic. Engineer feedback is labeled verified feedback.
- Hindsight memory metadata is string-only and includes structured `experience_json` for reliable reconstruction from chunks or metadata.
- Reflections are inferred lessons, not verified facts. If an optional reflection call fails during analysis, the analysis continues with a visible provenance warning and no fabricated reflection.
- Historical evidence citations not present in the retrieved Hindsight experiences are downgraded to `ai_inference` and surfaced in `provenance_warnings`.
- Known secret patterns (passwords, bearer tokens, API keys, JWTs, private keys, URL credentials, emails) are redacted before external LLM/Hindsight calls and in logs/audit summaries.

## Structured Errors

Errors use a consistent envelope:

```json
{
  "error": {
    "code": "HINDSIGHT_UNAVAILABLE",
    "message": "Hindsight is temporarily unavailable during recall.",
    "details": { "operation": "recall" },
    "retryable": true
  }
}
```

Validation errors return `422` with `VALIDATION_ERROR` and do not echo raw request input values. Unexpected errors return a generic `500` envelope without exposing tracebacks.

## Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

The default suite uses explicitly injected fakes and does not require network access or API keys. It covers risk rules, secret redaction, memory text/metadata round-trips, Hindsight/Groq error mapping, LLM invalid-response repair, API endpoints, provenance filtering, feedback sync failure handling, memory audits, and evaluation metrics.

Optional live integration tests are skipped unless explicitly enabled:

```powershell
$env:RUN_LIVE_INTEGRATION = "1"
# Also provide GROQ_API_KEY and HINDSIGHT_API_KEY/HINDSIGHT_API_URL in backend/.env
.\.venv\Scripts\python.exe -m pytest tests\test_live_integration.py -q
```

The live Hindsight test uses `HINDSIGHT_TEST_BANK_ID` if set, otherwise a separate `-integration-test` bank, to avoid mixing test data with seeded memories.

## Limitations

- Synthetic incident data is authored for demonstration and evaluation; it is not a production incident corpus.
- Evaluation scenarios are synthetic and held out from the seed set. Rule-based metrics are proxies; qualitative correctness and action safety still require manual review.
- Live Groq reasoning requires a valid `GROQ_API_KEY`; without one, analysis and comparison endpoints return structured errors instead of fabricated output. Hindsight recall/retain requires a reachable Hindsight API and valid key.
- NeverTwice is advisory only and does not execute remediation, run commands, or mutate production infrastructure.
- The access gate is a shared-password deployment guard, not per-user identity, roles, or audit attribution. Use Vercel Deployment Protection as an additional perimeter control where appropriate.
- Rate limiting is database-backed and keyed by client IP; high-volume public deployments should additionally configure Vercel Firewall rate limits.
- Vercel Services and its root-level configuration are currently Beta. The account plan must permit the configured function duration.
