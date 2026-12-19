# NeverTwice Frontend

React 19 + TypeScript + Vite workspace for the NeverTwice memory-aware incident response platform.

## Stack

- React 19, React Router 7, TanStack Query 5
- Tailwind CSS v4 with project-specific dark theme tokens
- Radix UI primitives, Lucide icons, Framer Motion
- Recharts for incident intake rhythm, failure patterns, and evaluation metrics
- Self-hosted Inter and JetBrains Mono variable fonts

## Requirements

- Node.js 20+
- Running NeverTwice FastAPI backend at `http://localhost:8000` (or `VITE_API_BASE_URL`)

## Commands

```powershell
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

## Configuration

Create `frontend/.env.local` if the backend is not on the default URL:

```env
VITE_API_BASE_URL=http://localhost:8000
```

The frontend only consumes the documented backend endpoints. It never reads backend `.env` files or displays provider credentials.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Command Center overview, intake trend, failed-remediation preview, rapid intake |
| `/incidents` | Structured incident intake and searchable incident queue |
| `/incidents/:incidentId` | Incident context, memory-aware analysis, feedback, risk checks |
| `/memory` | Hindsight recall search, experience inspection, memory operation audit |
| `/intelligence` | Cross-incident failure patterns, conflicting outcomes, context risk checks |
| `/evaluation` | Stateless baseline vs. NeverTwice comparison and rule-based metrics |
| `/demo` | Guided Redis OOM walkthrough against the live API |
| `/settings` | Read-only health, runtime configuration, and memory audit history |

## Notes

- Missing data is rendered as unavailable; the UI does not invent metrics, history, or recommendations.
- AI-inferred reflections and AI-generated evidence are labeled distinctly from verified feedback and historical evidence.
- Analysis, feedback, risk-check, recall, reflect, and evaluation requests use endpoint-specific timeouts and surface structured API errors.
- The guided demo persists progress in local storage so a walkthrough can resume after a refresh.
