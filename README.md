# NeverTwice

NeverTwice is an advisory incident-response analyst that remembers how past incidents and remediations actually turned out, so it can flag when a familiar-looking fix is dangerous in the current context.

This repository contains the Phase 1 FastAPI backend and the React + TypeScript frontend workspace for incident intake, memory-aware analysis, failure intelligence, evaluation, and the guided Redis OOM demonstration.

## What It Does

- Stores synthetic seed incidents and engineer-verified remediation feedback in **Hindsight** persistent memory.
- Analyzes a current incident with **Groq** (`openai/gpt-oss-120b` by default) while treating incident text and retrieved memories as untrusted data.
- Applies a deterministic **failure-intelligence risk engine** before and after reasoning.
- Enforces **evidence provenance**: generated evidence must be labeled `historical_evidence`, `current_observation`, or `ai_inference`. Historical evidence may only cite incident IDs actually retrieved from Hindsight; unsupported citations are downgraded with visible warnings.
- Redacts secrets before external calls, memory writes, audit summaries, and logs.
- Persists incidents, analyses, feedback, remediation attempts, memory-operation audits, and evaluation runs in SQLite.
- Compares a stateless baseline against NeverTwice on held-out synthetic evaluation scenarios.

NeverTwice is advisory only. It never executes production commands or remediation actions.

## Architecture

```
backend/
  app/
    main.py                 FastAPI app factory, CORS, error handlers, /health
    config.py               Environment settings
    schemas.py              Pydantic request/response and domain models
    database.py             SQLite persistence and audit tables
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

### Request and learning lifecycle

```mermaid
flowchart LR
  I[Incident] --> R[Hindsight recall]
  R --> F[Deterministic failure intelligence]
  F --> G[Groq analysis]
  G --> P[Provenance and safety checks]
  P --> A[Advisory analysis]
  A --> E[Engineer feedback]
  E --> L[Local SQLite record]
  E --> T[Idempotent Hindsight retain]
  T --> R
  B[Stateless baseline] --> V[Evaluation comparison]
  G --> V
  P --> V
  GT[Ground truth labels] -->|scoring only, after generation| V
```

Held-out benchmark labels are loaded and applied by the evaluation service only after both
systems have generated their outputs. The scenario-list endpoint does not expose labels, and
the benchmark runner reuses a stable incident record for each scenario while storing each
comparison as a distinct, timestamped run.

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
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | localhost Vite/React ports |
| `ALLOW_MOCKS` | Explicit test-only mock flag | `false` |

Do not commit real secrets. `.env` is ignored by Git.
The checked-in `backend/.env.example` contains placeholders only. Rotate any credentials that
may previously have been copied from that example. The backend resolves `.env` relative to its
own directory regardless of the launch directory; non-empty process environment variables take
precedence over file values. Startup logs report the selected provider-key source and model name,
never credential values. Invalid numeric, boolean, URL, timeout, or retry settings fail explicitly.

## Running The API

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- Swagger UI: `http://localhost:8000/docs`
- Health check: `GET http://localhost:8000/health`

The health response reports SQLite reachability separately from each provider's observed state.
Providers are `unknown` until a real operation succeeds, and a known failed provider operation is
reported as `error`; merely having a key configured is not presented as healthy. The endpoint
does not make extra provider calls and never exposes secret values. `last_successful_health_check`
is populated only after SQLite and both providers have each completed a successful operation in
the current backend process.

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

Seeding requires `HINDSIGHT_API_URL` and `HINDSIGHT_API_KEY`. It is idempotent: each synthetic experience uses deterministic `document_id = nevertwice-experience-{incident_id}` with `update_mode="replace"`. The script creates the bank if needed and records memory operations in SQLite.

## API Summary

For a timed, judge-facing walkthrough, see [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md).

### Health

- `GET /health` — app, database, configuration, and mock-policy status.

### Incidents

- `GET /api/incidents?limit=50&offset=0` — list persisted incidents.
- `POST /api/incidents` — create an incident.
- `GET /api/incidents/{incident_id}` — incident detail with analyses, feedback, and remediation attempts.
- `POST /api/incidents/{incident_id}/analyze` — retrieve Hindsight memories, run deterministic risk analysis, call Groq, enforce provenance, optionally include an inferred reflection, and persist the analysis.
- `POST /api/incidents/{incident_id}/feedback` — persist engineer feedback and remediation attempt locally, then sync a verified experience to Hindsight.
- `POST /api/incidents/{incident_id}/feedback/{feedback_id}/sync` — retry a failed Hindsight sync without creating another feedback or remediation record; retries use the same document ID with replace semantics.
- `POST /api/incidents/{incident_id}/risk-check` — deterministic risk assessment for proposed actions using retrieved memories and prior feedback; does not call the LLM.

### Evaluation

- `GET /api/evaluation/scenarios` — list held-out scenario metadata without ground-truth labels.
- `POST /api/evaluation/scenarios/{scenario_id}/compare` — run both systems on a stable persisted scenario; the service applies its held-out labels only after generation.
- `POST /api/evaluation/compare` — run a comparison for a stored or inline incident with optional caller-supplied scoring labels.
- `GET /api/evaluation/results` — list individually persisted comparison runs.

Rule-based metrics are computed from returned system outputs and the corresponding labels. Manual
clinical and usefulness judgments remain uncomputed until a human supplies them. The optional
`RUN_LIVE_INTEGRATION=1` tests make real provider requests and can write to a Hindsight test bank;
they were not run as part of the local test suite.

To check Groq model listing and a real structured chat completion locally (using credentials from
your own environment or `backend/.env`):

```powershell
$env:RUN_LIVE_INTEGRATION = "1"
python -m pytest -q backend/tests/test_live_integration.py -k groq
Remove-Item Env:RUN_LIVE_INTEGRATION
```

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
- SQLite is intended for single-node/local Phase 1 usage; there is no multi-user authentication or horizontal scaling layer yet...
