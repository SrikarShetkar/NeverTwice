import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Database,
  History,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Siren,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { PageHeader } from '../components/layout/PageHeader'
import { StatCard } from '../components/domain/StatCard'
import { SeverityBadge, StatusBadge } from '../components/domain/Indicators'
import { QuickIncidentForm } from '../components/incidents/QuickIncidentForm'
import { Button } from '../components/ui/Button'
import { buttonVariants } from '../components/ui/buttonVariants'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Alert, Badge, EmptyState, Skeleton } from '../components/ui/Feedback'
import { useToast } from '../components/ui/toastContext'
import {
  useCreateIncident,
  useHealth,
  useIncidents,
  useMemoryHistory,
  useMemoryRecall,
} from '../hooks/queries'
import type { IncidentRecord, RetrievedExperience } from '../lib/types'
import { cn, formatPercent, formatRelative, getErrorMessage, titleCase } from '../lib/utils'

const EMPTY_INCIDENTS: IncidentRecord[] = []
const EMPTY_EXPERIENCES: RetrievedExperience[] = []
const PATTERN_QUERY = 'failed remediation restart rollback side effects repeated mistake'

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

interface FailurePattern {
  action: string
  count: number
  sideEffects: Set<string>
  incidentIds: Set<string>
}

const LOOP_STAGES = [
  {
    key: 'retain',
    label: 'Retain',
    description: 'Verified feedback persisted to Hindsight',
    icon: Database,
  },
  {
    key: 'recall',
    label: 'Recall',
    description: 'Relevant experiences retrieved before reasoning',
    icon: BrainCircuit,
  },
  {
    key: 'reflect',
    label: 'Reflect',
    description: 'Inferred lessons generated on request',
    icon: Sparkles,
  },
] as const
const EMPTY_OPERATIONS: never[] = []

export default function CommandCenter() {
  const navigate = useNavigate()
  const toast = useToast()
  const health = useHealth()
  const incidents = useIncidents(100)
  const history = useMemoryHistory(100)
  const createIncident = useCreateIncident()
  const recall = useMemoryRecall()
  const didLoadPatterns = useRef(false)

  useEffect(() => {
    if (didLoadPatterns.current) return
    didLoadPatterns.current = true
    recall.mutate({
      query: PATTERN_QUERY,
      budget: 'high',
      max_tokens: 16000,
      types: ['world', 'experience'],
    })
  }, [recall])

  const incidentItems = incidents.data?.items ?? EMPTY_INCIDENTS
  const memoryOps = history.data?.items ?? EMPTY_OPERATIONS
  const experiences = recall.data?.experiences ?? EMPTY_EXPERIENCES

  const newCount = incidentItems.filter((item) => item.status === 'new').length
  const triagedCount = incidentItems.filter((item) => item.status !== 'new').length
  const successfulOps = memoryOps.filter((item) => item.status === 'success').length
  const syncRate = memoryOps.length ? successfulOps / memoryOps.length : null
  const failedOps = memoryOps.filter((item) => item.status === 'failed').length

  const loopStages = useMemo(
    () =>
      LOOP_STAGES.map((stage) => {
        const operations = memoryOps.filter((item) => item.operation === stage.key)
        return {
          ...stage,
          total: operations.length,
          succeeded: operations.filter((item) => item.status === 'success').length,
          latest: operations[0] ?? null,
        }
      }),
    [memoryOps],
  )

  const chartData = useMemo(() => {
    const days = Array.from({ length: 7 }).map((_, index) => {
      const date = new Date()
      date.setHours(0, 0, 0, 0)
      date.setDate(date.getDate() - (6 - index))
      return {
        key: localDateKey(date),
        label: new Intl.DateTimeFormat('en', { weekday: 'short' }).format(date),
        incidents: 0,
      }
    })
    const map = new Map(days.map((day) => [day.key, day]))
    for (const incident of incidentItems) {
      const created = new Date(incident.created_at)
      if (Number.isNaN(created.getTime())) continue
      const day = map.get(localDateKey(created))
      if (day) day.incidents += 1
    }
    return days
  }, [incidentItems])

  const failurePatterns = useMemo<FailurePattern[]>(() => {
    const map = new Map<string, FailurePattern>()
    for (const retrieved of experiences) {
      const experience = retrieved.experience
      for (const attempt of experience.attempted_remediation) {
        if (attempt.outcome !== 'failed') continue
        const key = attempt.action.trim().toLowerCase()
        const pattern = map.get(key) ?? {
          action: attempt.action.trim(),
          count: 0,
          sideEffects: new Set<string>(),
          incidentIds: new Set<string>(),
        }
        pattern.count += 1
        pattern.incidentIds.add(experience.incident_id)
        for (const effect of [...attempt.side_effects, ...experience.side_effects]) {
          pattern.sideEffects.add(effect)
        }
        map.set(key, pattern)
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count || a.action.localeCompare(b.action))
      .slice(0, 4)
  }, [experiences])

  const refreshAll = () => {
    incidents.refetch()
    history.refetch()
    health.refetch()
    recall.mutate({
      query: PATTERN_QUERY,
      budget: 'high',
      max_tokens: 16000,
      types: ['world', 'experience'],
    })
  }

  const handleQuickCreate = async (payload: Parameters<typeof createIncident.mutateAsync>[0]) => {
    try {
      const incident = await createIncident.mutateAsync(payload)
      toast.success('Incident captured', `${incident.title} is ready for analysis.`)
      navigate(`/incidents/${incident.id}`)
    } catch (error) {
      toast.error('Could not create incident', getErrorMessage(error))
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations overview"
        title="Command Center"
        description="Triage new signals, inspect what the institution has already learned, and move from incident intake to memory-aware guidance."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              icon={<RefreshCw className="h-4 w-4" />}
              loading={incidents.isFetching || history.isFetching}
              onClick={refreshAll}
            >
              Refresh
            </Button>
            <Link to="/demo" className={buttonVariants({ variant: 'primary', size: 'md' })}>
              <PlayCircle className="h-4 w-4" />
              Start guided demo
            </Link>
          </>
        }
      />

      {health.isError ? (
        <Alert tone="danger" title="The NeverTwice API is unreachable">
          {getErrorMessage(health.error)} Check that the FastAPI server is running on port 8000.
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Incidents"
          value={incidents.data?.count ?? 0}
          hint={`${newCount} awaiting analysis`}
          icon={Siren}
          tone="accent"
          loading={incidents.isPending}
        />
        <StatCard
          label="Triaged incidents"
          value={triagedCount}
          hint="Analysed or feedback recorded"
          icon={BrainCircuit}
          tone="cyan"
          loading={incidents.isPending}
        />
        <StatCard
          label="Memory operations"
          value={history.data?.count ?? 0}
          hint={`${failedOps} failed · ${loopStages[0].total} retain${loopStages[0].total === 1 ? '' : 's'}`}
          icon={Database}
          tone={failedOps ? 'amber' : 'emerald'}
          loading={history.isPending}
        />
        <StatCard
          label="Memory sync rate"
          value={syncRate === null ? '—' : formatPercent(syncRate)}
          hint={health.data ? `Bank ${health.data.hindsight_bank_id}` : 'Hindsight status unavailable'}
          icon={Activity}
          tone={syncRate !== null && syncRate < 1 ? 'amber' : 'emerald'}
          loading={history.isPending || health.isPending}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader
              title="Retain → Recall → Reflect"
              description="Observed Hindsight activity behind every memory-aware analysis."
              icon={<Database className="h-4 w-4" />}
              action={
                <Link
                  to="/memory"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright transition-colors hover:text-ink"
                >
                  Inspect memory <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <CardContent className="p-4">
              {history.isError ? (
                <Alert tone="warning" title="Memory activity unavailable">
                  {getErrorMessage(history.error)}
                </Alert>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {loopStages.map((stage, index) => {
                    const Icon = stage.icon
                    return (
                      <div
                        key={stage.key}
                        className="relative rounded-xl border border-line/80 bg-surface/45 p-3.5"
                      >
                        {index < loopStages.length - 1 ? (
                          <ArrowRight className="absolute top-1/2 -right-2.5 z-10 hidden h-4 w-4 -translate-y-1/2 text-muted md:block" />
                        ) : null}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-accent-bright">
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            <p className="text-xs font-semibold text-ink">{stage.label}</p>
                          </div>
                          {history.isPending ? (
                            <Skeleton className="h-6 w-10" />
                          ) : (
                            <span className="tabular text-xl leading-none font-semibold text-ink">
                              {stage.total}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-[11px] leading-relaxed text-muted">
                          {stage.description}
                        </p>
                        <div className="mt-2.5 flex min-h-5 flex-wrap items-center gap-1.5">
                          {stage.latest ? (
                            <>
                              <Badge
                                variant={stage.latest.status === 'success' ? 'success' : 'danger'}
                                dot
                              >
                                {titleCase(stage.latest.status)}
                              </Badge>
                              <span className="truncate text-[10px] text-muted">
                                {formatRelative(stage.latest.created_at)}
                                {stage.latest.incident_id ? ` · ${stage.latest.incident_id}` : ''}
                              </span>
                            </>
                          ) : history.isPending ? (
                            <span className="text-[10px] text-muted">Loading activity…</span>
                          ) : (
                            <span className="text-[10px] text-muted">No {stage.key} event yet</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <Card>
              <CardHeader
                title="Previously failed remediations"
                description="Failed actions recalled from institutional experience."
                icon={<ShieldAlert className="h-4 w-4" />}
                action={
                  <Link
                    to="/intelligence"
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright transition-colors hover:text-ink"
                  >
                    Explore <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              <CardContent className="space-y-2.5 p-4">
                {recall.isPending ? (
                  <>
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                  </>
                ) : recall.isError ? (
                  <Alert tone="warning" title="Memory preview unavailable">
                    {getErrorMessage(recall.error)}
                  </Alert>
                ) : failurePatterns.length === 0 ? (
                  <EmptyState
                    icon={Database}
                    title="No failure patterns surfaced"
                    description="Recall did not return failed remediation attempts for this query. Absence of a recalled failure is not evidence that an action is safe."
                    className="border-0 bg-transparent py-5"
                    action={
                      <Link
                        to="/memory"
                        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                      >
                        Search Memory Vault
                      </Link>
                    }
                  />
                ) : (
                  <>
                    {failurePatterns.map((pattern) => (
                      <div
                        key={pattern.action}
                        className="rounded-xl border border-line/80 bg-surface/45 p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm font-medium text-ink">{pattern.action}</p>
                          <Badge variant="danger" className="shrink-0">
                            failed {pattern.count}×
                          </Badge>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted">
                          Seen in {pattern.incidentIds.size} experience
                          {pattern.incidentIds.size === 1 ? '' : 's'}
                          {pattern.sideEffects.size
                            ? ` · side effects: ${Array.from(pattern.sideEffects).slice(0, 2).join(', ')}`
                            : ''}
                        </p>
                      </div>
                    ))}
                    <p className="pt-1 text-[10px] leading-relaxed text-muted">
                      Based on {experiences.length} recalled experience
                      {experiences.length === 1 ? '' : 's'}. No recalled failure does not prove an action is
                      safe.
                    </p>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="Incident intake rhythm"
                description="Structured incidents recorded in the last seven days."
                icon={<Activity className="h-4 w-4" />}
                action={
                  <Badge variant="muted" dot>
                    Live data
                  </Badge>
                }
              />
              <CardContent className="p-4">
                {incidents.isPending ? (
                  <Skeleton className="h-[150px] w-full" />
                ) : incidents.isError ? (
                  <Alert tone="danger" title="Incident list unavailable">
                    {getErrorMessage(incidents.error)}
                  </Alert>
                ) : incidentItems.length === 0 ? (
                  <EmptyState
                    icon={Siren}
                    title="No incidents in view"
                    description="Capture the first incident from the intake form. The trend will appear here using real records."
                    className="border-0 bg-transparent py-6"
                  />
                ) : (
                  <div className="h-[150px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 6, right: 4, left: -28, bottom: 0 }}>
                        <defs>
                          <linearGradient id="incidentFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.42} />
                            <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#22304b" strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: '#98a7c0', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: '#98a7c0', fontSize: 10 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip
                          contentStyle={{
                            background: '#111a2b',
                            border: '1px solid #34486c',
                            borderRadius: 12,
                            fontSize: 12,
                            color: '#f0f4fb',
                          }}
                          labelStyle={{ color: '#bfc9dc' }}
                          itemStyle={{ color: '#c4b5fd' }}
                        />
                        <Area
                          type="monotone"
                          dataKey="incidents"
                          stroke="#a78bfa"
                          strokeWidth={2}
                          fill="url(#incidentFill)"
                          isAnimationActive={false}
                          dot={{ r: 2.5, fill: '#0d1421', stroke: '#a78bfa', strokeWidth: 2 }}
                          activeDot={{ r: 4, fill: '#a78bfa', stroke: '#0d1421', strokeWidth: 2 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Recent incidents"
              description="Latest structured incidents and their current analysis state."
              icon={<Siren className="h-4 w-4" />}
              action={
                <Link
                  to="/incidents"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright transition-colors hover:text-ink"
                >
                  Open workspace <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            {incidents.isPending ? (
              <CardContent className="space-y-3">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </CardContent>
            ) : incidents.isError ? (
              <CardContent>
                <Alert tone="danger" title="Recent incidents unavailable">
                  {getErrorMessage(incidents.error)}
                </Alert>
              </CardContent>
            ) : incidentItems.length === 0 ? (
              <CardContent>
                <EmptyState
                  icon={Siren}
                  title="No incidents captured yet"
                  description="Use rapid intake to create a structured incident. It will appear here and in the Incident Workspace."
                  className="border-0 bg-transparent py-8"
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line/70 text-[10px] tracking-[0.14em] text-muted uppercase">
                      <th className="px-5 py-2.5 font-medium">Incident</th>
                      <th className="px-4 py-2.5 font-medium">Service</th>
                      <th className="px-4 py-2.5 font-medium">Severity</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-5 py-2.5 text-right font-medium">Captured</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incidentItems.slice(0, 6).map((incident) => (
                      <tr
                        key={incident.id}
                        onClick={() => navigate(`/incidents/${incident.id}`)}
                        className="cursor-pointer border-b border-line/50 transition-colors last:border-0 hover:bg-panel-raised/50"
                      >
                        <td className="max-w-[300px] px-5 py-3">
                          <button
                            type="button"
                            className="block max-w-full truncate text-left font-medium text-ink hover:text-accent-bright"
                            onClick={(event) => {
                              event.stopPropagation()
                              navigate(`/incidents/${incident.id}`)
                            }}
                          >
                            {incident.title}
                          </button>
                          <p className="mt-0.5 truncate text-[11px] text-muted">
                            {incident.error_symptoms[0] ?? 'No symptom summary'}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-subtle">{incident.service}</td>
                        <td className="px-4 py-3">
                          <SeverityBadge severity={incident.severity} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={incident.status} />
                        </td>
                        <td className="px-5 py-3 text-right text-xs whitespace-nowrap text-muted">
                          {formatRelative(incident.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Rapid intake"
              description="Capture a new incident without leaving the overview."
              icon={<Sparkles className="h-4 w-4" />}
            />
            <CardContent className="p-4">
              <QuickIncidentForm onSubmit={handleQuickCreate} loading={createIncident.isPending} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Hindsight activity"
              description="Latest recall, retain, and reflection operations."
              icon={<History className="h-4 w-4" />}
              action={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh memory activity"
                  onClick={() => history.refetch()}
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', history.isFetching && 'animate-spin')} />
                </Button>
              }
            />
            <CardContent className="space-y-3 p-4">
              {history.isError ? (
                <Alert tone="warning" title="Memory history unavailable">
                  {getErrorMessage(history.error)}
                </Alert>
              ) : history.isPending ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : memoryOps.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No memory activity yet"
                  description="Recall and retain operations will appear here as you analyze incidents and record feedback."
                  className="border-0 bg-transparent py-5"
                />
              ) : (
                <div className="space-y-1.5">
                  {memoryOps.slice(0, 5).map((operation) => (
                    <div
                      key={operation.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-line/70 bg-surface/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-ink">
                          {titleCase(operation.operation)}
                          <span className="ml-1.5 font-mono text-[10px] font-normal text-muted">
                            {operation.incident_id ?? 'no incident'}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-muted">
                          {operation.latency_ms} ms · {formatRelative(operation.created_at)}
                          {operation.external_id ? ` · ${operation.external_id}` : ''}
                        </p>
                      </div>
                      <StatusBadge status={operation.status} />
                    </div>
                  ))}
                </div>
              )}
              <dl className="space-y-2 border-t border-line/70 pt-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Memory bank</dt>
                  <dd className="truncate font-mono text-subtle">
                    {health.data?.hindsight_bank_id ?? '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Hindsight</dt>
                  <dd className={cn(health.data?.hindsight_configured ? 'text-emerald' : 'text-amber')}>
                    {health.isPending
                      ? 'Checking…'
                      : health.data?.hindsight_configured
                        ? 'Configured'
                        : 'Not configured'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Groq reasoning</dt>
                  <dd className={cn(health.data?.groq_configured ? 'text-emerald' : 'text-amber')}>
                    {health.isPending
                      ? 'Checking…'
                      : health.data?.groq_configured
                        ? 'Configured'
                        : 'Not configured'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Database</dt>
                  <dd className={cn(health.data?.database === 'ok' ? 'text-emerald' : 'text-rose')}>
                    {health.isPending ? 'Checking…' : titleCase(health.data?.database ?? 'unknown')}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-accent/25 bg-gradient-to-br from-accent/[0.12] via-panel to-panel">
            <CardContent className="p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/30 bg-accent/15 text-accent-bright">
                <PlayCircle className="h-4.5 w-4.5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">See memory change a decision</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                Run the Redis OOM scenario end to end: recall, failed-fix detection, verified feedback,
                and a follow-up analysis.
              </p>
              <Link
                to="/demo"
                className={cn(buttonVariants({ variant: 'primary', size: 'sm' }), 'mt-4')}
              >
                Open guided demo
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
