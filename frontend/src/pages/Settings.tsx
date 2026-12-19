import {
  Activity,
  BrainCircuit,
  Database,
  ExternalLink,
  History,
  KeyRound,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
} from 'lucide-react'

import { PageHeader } from '../components/layout/PageHeader'
import { StatusBadge } from '../components/domain/Indicators'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Alert, Badge, EmptyState, Skeleton } from '../components/ui/Feedback'
import { useHealth, useMemoryHistory } from '../hooks/queries'
import { API_BASE_URL } from '../lib/api'
import { cn, formatDate, formatRelative, getErrorMessage, titleCase } from '../lib/utils'

function CheckRow({
  label,
  description,
  ok,
  value,
}: {
  label: string
  description: string
  ok: boolean | null
  value: string
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line/60 py-3 last:border-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-subtle">{value}</span>
        <span
          className={cn(
            'h-2 w-2 rounded-full',
            ok === null ? 'bg-muted' : ok ? 'bg-emerald shadow-[0_0_10px_rgba(52,211,153,0.7)]' : 'bg-rose',
          )}
        />
      </div>
    </div>
  )
}

export default function Settings() {
  const health = useHealth()
  const history = useMemoryHistory(100)
  const operations = history.data?.items ?? []
  const data = health.data

  const operationCounts = operations.reduce<Record<string, number>>((counts, operation) => {
    counts[operation.operation] = (counts[operation.operation] ?? 0) + 1
    return counts
  }, {})
  const failedOperations = operations.filter((operation) => operation.status === 'failed').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Runtime and integration"
        title="Settings"
        description="Inspect backend connectivity, Hindsight memory configuration, observable model readiness, and recent memory operations. Configuration is read-only and secrets never reach the browser."
        actions={
          <Button
            variant="secondary"
            size="md"
            icon={<RefreshCw className="h-4 w-4" />}
            loading={health.isFetching || history.isFetching}
            onClick={() => {
              health.refetch()
              history.refetch()
            }}
          >
            Refresh status
          </Button>
        }
      />

      {health.isError ? (
        <Alert tone="danger" title="Backend health check failed">
          {getErrorMessage(health.error)} Confirm FastAPI is running and reachable at{' '}
          <span className="font-mono">{API_BASE_URL}</span>.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Card>
          <CardHeader
            title="System health"
            description="Live values from the backend health endpoint."
            icon={<Server className="h-4 w-4" />}
            action={
              data ? (
                <Badge variant={data.status === 'ok' ? 'success' : 'warning'} dot>
                  {titleCase(data.status)}
                </Badge>
              ) : undefined
            }
          />
          <CardContent>
            {health.isPending ? (
              <div className="space-y-3">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : data ? (
              <div>
                <CheckRow
                  label="FastAPI backend"
                  description={`${data.app} v${data.version} · ${data.app_env}`}
                  ok={true}
                  value="Reachable"
                />
                <CheckRow
                  label="SQLite persistence"
                  description="Incidents, analyses, feedback, and memory operation audit records."
                  ok={data.database === 'ok'}
                  value={titleCase(data.database)}
                />
                <CheckRow
                  label="Hindsight memory"
                  description={`Bank · ${data.hindsight_bank_id}`}
                  ok={data.hindsight_configured}
                  value={data.hindsight_configured ? 'Configured' : 'Not configured'}
                />
                <CheckRow
                  label="Groq reasoning"
                  description="LLM provider used for root-cause analysis and recommendations."
                  ok={data.groq_configured}
                  value={data.groq_configured ? 'Configured' : 'Not configured'}
                />
                <CheckRow
                  label="Mocks explicitly allowed"
                  description="When enabled, mock adapters can operate without live provider credentials."
                  ok={data.mocks_allowed}
                  value={data.mocks_allowed ? 'Allowed' : 'Disabled'}
                />
                <p className="mt-3 text-[11px] text-muted">
                  Last checked {formatRelative(data.timestamp)} · backend timestamp {formatDate(data.timestamp)}
                </p>
              </div>
            ) : (
              <Alert tone="warning" title="Health data unavailable">
                Start the backend to populate runtime checks.
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Runtime configuration"
            description="Non-secret settings visible to the client."
            icon={<SettingsIcon className="h-4 w-4" />}
          />
          <CardContent>
            <dl className="space-y-3 text-xs">
              <div className="flex items-start justify-between gap-4">
                <dt className="text-muted">Frontend API base URL</dt>
                <dd className="max-w-[60%] text-right font-mono break-all text-subtle">{API_BASE_URL}</dd>
              </div>
              <div className="flex items-start justify-between gap-4">
                <dt className="text-muted">Application</dt>
                <dd className="text-right text-subtle">{data ? `${data.app} v${data.version}` : '—'}</dd>
              </div>
              <div className="flex items-start justify-between gap-4">
                <dt className="text-muted">Environment</dt>
                <dd className="text-right text-subtle">{data?.app_env ?? '—'}</dd>
              </div>
              <div className="flex items-start justify-between gap-4">
                <dt className="text-muted">Hindsight bank ID</dt>
                <dd className="text-right font-mono text-subtle">{data?.hindsight_bank_id ?? '—'}</dd>
              </div>
              <div className="flex items-start justify-between gap-4">
                <dt className="text-muted">Browser-exposed secrets</dt>
                <dd className="text-right text-emerald">None</dd>
              </div>
            </dl>
            <div className="mt-5 flex flex-wrap gap-2 border-t border-line/70 pt-4">
              <a
                href={`${API_BASE_URL}/docs`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-panel-raised/70 px-3 py-2 text-xs font-medium text-subtle transition-colors hover:border-accent/40 hover:text-ink"
              >
                FastAPI docs <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={`${API_BASE_URL}/health`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-panel-raised/70 px-3 py-2 text-xs font-medium text-subtle transition-colors hover:border-accent/40 hover:text-ink"
              >
                Raw health JSON <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald/25 bg-emerald/10 text-emerald">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Retained</p>
              <p className="tabular text-xl font-semibold text-ink">{operationCounts.retain ?? 0}</p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan/25 bg-cyan/10 text-cyan">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Recalled</p>
              <p className="tabular text-xl font-semibold text-ink">{operationCounts.recall ?? 0}</p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
              <BrainCircuit className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Reflected</p>
              <p className="tabular text-xl font-semibold text-ink">{operationCounts.reflect ?? 0}</p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose/25 bg-rose/10 text-rose">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Failed ops</p>
              <p className="tabular text-xl font-semibold text-ink">{failedOperations}</p>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Memory operation audit"
          description="Recent retain, recall, and reflection operations recorded by the backend."
          icon={<History className="h-4 w-4" />}
          action={
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => history.refetch()}
            >
              Refresh
            </Button>
          }
        />
        {history.isPending ? (
          <CardContent className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        ) : history.isError ? (
          <CardContent>
            <Alert tone="danger" title="Memory history unavailable">
              {getErrorMessage(history.error)}
            </Alert>
          </CardContent>
        ) : operations.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={History}
              title="No memory operations recorded"
              description="Run an analysis or submit engineer feedback to generate Hindsight retain, recall, or reflect operations."
              className="border-0 bg-transparent py-8"
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-line/70 text-[10px] tracking-[0.14em] text-muted uppercase">
                  <th className="px-5 py-3 font-medium">Operation</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Incident</th>
                  <th className="px-4 py-3 font-medium">Latency</th>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-5 py-3 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {operations.slice(0, 30).map((operation) => (
                  <tr key={operation.id} className="border-b border-line/50 last:border-0">
                    <td className="px-5 py-3">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                        {operation.operation === 'retain' ? (
                          <KeyRound className="h-3.5 w-3.5 text-emerald" />
                        ) : operation.operation === 'recall' ? (
                          <Database className="h-3.5 w-3.5 text-cyan" />
                        ) : (
                          <BrainCircuit className="h-3.5 w-3.5 text-accent-bright" />
                        )}
                        {titleCase(operation.operation)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={operation.status} />
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 font-mono text-[11px] text-subtle">
                      {operation.incident_id ?? '—'}
                    </td>
                    <td className="tabular px-4 py-3 text-xs text-subtle">{operation.latency_ms} ms</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-muted">
                      {formatDate(operation.created_at)}
                    </td>
                    <td className="max-w-[260px] truncate px-5 py-3 text-xs text-muted">
                      {operation.error ?? operation.external_id ?? operation.response_summary ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Alert tone="neutral" title="Read-only configuration">
        Provider credentials, API keys, and server environment variables are intentionally not editable or visible
        from the browser. Configure them in the backend environment file and restart the API process.
      </Alert>
    </div>
  )
}
