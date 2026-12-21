import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Database,
  Layers,
  ListChecks,
  PlayCircle,
  RefreshCw,
  Repeat2,
  ShieldAlert,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { RiskCheckPanel } from '../components/incidents/RiskCheckPanel'
import { StatCard } from '../components/domain/StatCard'
import { PageHeader } from '../components/layout/PageHeader'
import { Button } from '../components/ui/Button'
import { buttonVariants } from '../components/ui/buttonVariants'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Alert, Badge, EmptyState, Skeleton } from '../components/ui/Feedback'
import { Select } from '../components/ui/Overlays'
import { useIncidents, useMemoryRecall } from '../hooks/queries'
import type { RetrievedExperience } from '../lib/types'
import { cn, formatRelative, getErrorMessage, titleCase, truncate } from '../lib/utils'

const ANALYSIS_QUERY =
  'failed remediation restart rollback eviction policy side effects conflicting outcomes prerequisites'
const EMPTY_EXPERIENCES: RetrievedExperience[] = []

interface RemediationPattern {
  key: string
  action: string
  failedCount: number
  successCount: number
  partialCount: number
  incidentIds: Set<string>
  sideEffects: Set<string>
  prerequisites: Set<string>
  lessons: Set<string>
  notes: Set<string>
  contexts: Set<string>
}

export default function FailureIntelligence() {
  const recall = useMemoryRecall()
  const incidents = useIncidents(100)
  const didLoad = useRef(false)
  const [selectedIncidentId, setSelectedIncidentId] = useState('')
  const [selectedPatternId, setSelectedPatternId] = useState('')

  const runRecall = () => {
    recall.mutate({
      query: ANALYSIS_QUERY,
      budget: 'high',
      max_tokens: 16000,
      types: ['world', 'experience'],
    })
  }

  useEffect(() => {
    if (didLoad.current) return
    didLoad.current = true
    runRecall()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const experiences = recall.data?.experiences ?? EMPTY_EXPERIENCES

  const patterns = useMemo<RemediationPattern[]>(() => {
    const map = new Map<string, RemediationPattern>()
    for (const retrieved of experiences) {
      const experience = retrieved.experience
      for (const attempt of experience.attempted_remediation) {
        const action = attempt.action.trim()
        if (!action) continue
        const key = action.toLowerCase()
        const pattern = map.get(key) ?? {
          key,
          action,
          failedCount: 0,
          successCount: 0,
          partialCount: 0,
          incidentIds: new Set<string>(),
          sideEffects: new Set<string>(),
          prerequisites: new Set<string>(),
          lessons: new Set<string>(),
          notes: new Set<string>(),
          contexts: new Set<string>(),
        }
        if (attempt.outcome === 'failed') pattern.failedCount += 1
        if (attempt.outcome === 'successful') pattern.successCount += 1
        if (attempt.outcome === 'partially_successful') pattern.partialCount += 1
        pattern.incidentIds.add(experience.incident_id)
        pattern.contexts.add(`${experience.service} / ${experience.environment}`)
        if (attempt.notes.trim()) pattern.notes.add(attempt.notes.trim())
        for (const effect of [...attempt.side_effects, ...experience.side_effects]) {
          pattern.sideEffects.add(effect)
        }
        for (const prerequisite of [...attempt.prerequisites, ...experience.prerequisites]) {
          pattern.prerequisites.add(prerequisite)
        }
        if (experience.lessons_learned) pattern.lessons.add(experience.lessons_learned)
        map.set(key, pattern)
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.failedCount - a.failedCount ||
        b.successCount - a.successCount ||
        a.action.localeCompare(b.action),
    )
  }, [experiences])

  const failedPatterns = useMemo(
    () => patterns.filter((pattern) => pattern.failedCount > 0),
    [patterns],
  )
  const conflictingPatterns = useMemo(
    () => patterns.filter((pattern) => pattern.failedCount > 0 && pattern.successCount > 0),
    [patterns],
  )
  const repeatedPatterns = useMemo(
    () => patterns.filter((pattern) => pattern.failedCount >= 2),
    [patterns],
  )
  const sideEffectCount = useMemo(
    () => new Set(patterns.flatMap((pattern) => Array.from(pattern.sideEffects))).size,
    [patterns],
  )

  const selectedPattern = useMemo(() => {
    return (
      patterns.find((pattern) => pattern.key === selectedPatternId) ??
      repeatedPatterns[0] ??
      failedPatterns[0] ??
      patterns[0] ??
      null
    )
  }, [failedPatterns, patterns, repeatedPatterns, selectedPatternId])

  const chartData = useMemo(
    () =>
      failedPatterns.slice(0, 6).map((pattern) => ({
        name: truncate(pattern.action, 26),
        failed: pattern.failedCount,
        successful: pattern.successCount,
      })),
    [failedPatterns],
  )

  const incidentOptions = useMemo(
    () => [
      { value: '', label: 'Select an incident…' },
      ...(incidents.data?.items ?? []).map((incident) => ({
        value: incident.id,
        label: `${truncate(incident.title, 46)} · ${incident.service}`,
      })),
    ],
    [incidents.data],
  )

  const suggestedActions = selectedPattern ? [selectedPattern.action] : []

  const serviceContext = useMemo(() => {
    const map = new Map<string, { service: string; environments: Set<string>; count: number }>()
    for (const retrieved of experiences) {
      const experience = retrieved.experience
      const current = map.get(experience.service) ?? {
        service: experience.service,
        environments: new Set<string>(),
        count: 0,
      }
      current.environments.add(experience.environment)
      current.count += 1
      map.set(experience.service, current)
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count)
  }, [experiences])

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Cross-incident learning"
        title="Failure Intelligence"
        description="Surface repeated mistakes, conflicting outcomes, side effects, and context dependencies across the institutional memory record. Test proposed actions against a specific incident before acting."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              icon={<RefreshCw className="h-4 w-4" />}
              loading={recall.isPending}
              onClick={runRecall}
            >
              Refresh patterns
            </Button>
            <Link to="/demo" className={buttonVariants({ variant: 'primary', size: 'md' })}>
              <PlayCircle className="h-4 w-4" />
              Guided demo
            </Link>
          </>
        }
      />

      {recall.isError ? (
        <Alert tone="danger" title="Could not load failure patterns from memory">
          {getErrorMessage(recall.error)}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Failure patterns"
          value={failedPatterns.length}
          hint={`${patterns.length} remediation actions observed`}
          icon={ShieldAlert}
          tone="rose"
          loading={recall.isPending}
        />
        <StatCard
          label="Repeated failures"
          value={repeatedPatterns.length}
          hint="Actions that failed in 2+ experiences"
          icon={Repeat2}
          tone="amber"
          loading={recall.isPending}
        />
        <StatCard
          label="Conflicting outcomes"
          value={conflictingPatterns.length}
          hint="Same action succeeded and failed"
          icon={Layers}
          tone="cyan"
          loading={recall.isPending}
        />
        <StatCard
          label="Distinct side effects"
          value={sideEffectCount}
          hint="Observed across recalled remediation attempts"
          icon={Activity}
          tone="accent"
          loading={recall.isPending}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader
              title="Failed remediation actions"
              description="Failure counts and successful uses of the same action across recalled experiences."
              icon={<BrainCircuit className="h-4 w-4" />}
              action={
                recall.data ? (
                  <Badge variant="muted">
                    {recall.data.experiences.length} experiences scanned
                  </Badge>
                ) : undefined
              }
            />
            <CardContent className="p-4">
              {recall.isPending ? (
                <Skeleton className="h-[220px] w-full" />
              ) : recall.isError ? (
                <EmptyState
                  icon={Database}
                  title="Pattern data unavailable"
                  description="Failure patterns are derived from Hindsight recall. Retry once the API and memory bank are reachable."
                  action={
                    <Button variant="secondary" onClick={runRecall}>
                      Retry recall
                    </Button>
                  }
                />
              ) : chartData.length === 0 ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="No failed remediation patterns"
                  description="The current recall did not return any experienced failed actions. Absence of recalled failures is not evidence that a remediation is safe."
                  className="border-0 bg-transparent py-7"
                />
              ) : (
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      barGap={4}
                    >
                      <CartesianGrid stroke="#22304b" strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tick={{ fill: '#98a7c0', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={190}
                        tick={{ fill: '#bfc9dc', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ChartTooltip
                        cursor={{ fill: 'rgba(139,92,246,0.06)' }}
                        contentStyle={{
                          background: '#111a2b',
                          border: '1px solid #34486c',
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                        labelStyle={{ color: '#f0f4fb' }}
                      />
                      <Bar
                        dataKey="failed"
                        name="Failed"
                        fill="#fb7185"
                        radius={[0, 4, 4, 0]}
                        barSize={11}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="successful"
                        name="Successful"
                        fill="#34d399"
                        radius={[0, 4, 4, 0]}
                        barSize={11}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Pattern index"
              description="Select a remediation action to inspect outcomes, context risks, and contradictions."
              icon={<ListChecks className="h-4 w-4" />}
              action={<Badge variant="muted">{patterns.length} actions</Badge>}
            />
            {recall.isPending ? (
              <CardContent className="space-y-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </CardContent>
            ) : patterns.length === 0 ? (
              <CardContent>
                <EmptyState
                  icon={ListChecks}
                  title="No remediation history recalled"
                  description="Try a broader memory query from Memory Vault or seed the synthetic dataset."
                  className="border-0 bg-transparent py-6"
                />
              </CardContent>
            ) : (
              <div className="divide-y divide-line/60">
                {patterns.map((pattern) => {
                  const conflicting = pattern.failedCount > 0 && pattern.successCount > 0
                  const repeated = pattern.failedCount >= 2
                  const selected = selectedPattern?.key === pattern.key
                  return (
                    <button
                      key={pattern.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedPatternId(pattern.key)}
                      className={cn(
                        'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition-colors sm:grid-cols-[minmax(0,1fr)_78px_82px_auto]',
                        selected ? 'bg-accent/[0.08]' : 'hover:bg-panel-raised/50',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Repeat2
                            className={cn(
                              'h-3.5 w-3.5 shrink-0',
                              selected ? 'text-accent-bright' : 'text-muted',
                            )}
                          />
                          <p className="truncate text-sm font-medium text-ink">{pattern.action}</p>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {repeated ? (
                            <Badge variant="danger">Repeated failure</Badge>
                          ) : pattern.failedCount ? (
                            <Badge variant="warning">Failed once</Badge>
                          ) : (
                            <Badge variant="success">No failures recalled</Badge>
                          )}
                          {conflicting ? <Badge variant="warning">Conflicting outcomes</Badge> : null}
                          {pattern.sideEffects.size ? (
                            <Badge variant="muted">{pattern.sideEffects.size} side effects</Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-[11px] text-muted">
                          {Array.from(pattern.contexts).slice(0, 3).join(' · ')}
                        </p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <p className="tabular text-sm font-semibold text-rose">{pattern.failedCount}</p>
                        <p className="text-[10px] text-muted">failed</p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <p className="tabular text-sm font-semibold text-emerald">
                          {pattern.successCount}
                        </p>
                        <p className="text-[10px] text-muted">succeeded</p>
                      </div>
                      <div className="flex items-center justify-end gap-1 text-[11px] font-medium text-accent-bright">
                        <span className="hidden xl:inline">{selected ? 'Selected' : 'Inspect'}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Context coverage"
              description="Services and environments represented in the recalled experience set."
              icon={<Layers className="h-4 w-4" />}
              action={
                recall.data ? (
                  <span className="text-[10px] text-muted">
                    Last recall {formatRelative(recall.data.retrieved_at)} ·{' '}
                    {titleCase(recall.data.backend)}
                  </span>
                ) : undefined
              }
            />
            <CardContent className="grid gap-2 p-4 sm:grid-cols-2">
              {serviceContext.length ? (
                serviceContext.map((item) => (
                  <div
                    key={item.service}
                    className="flex items-center justify-between gap-3 rounded-lg border border-line/70 bg-surface/40 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-ink">{item.service}</p>
                      <p className="mt-0.5 truncate text-[10px] text-muted">
                        {Array.from(item.environments).join(', ')}
                      </p>
                    </div>
                    <Badge variant="muted">
                      {item.count} incident{item.count === 1 ? '' : 's'}
                    </Badge>
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted">
                  {recall.isPending ? 'Recalling experiences…' : 'No service context available.'}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="border-accent/25">
            <CardHeader
              title="Selected remediation intelligence"
              description="Outcomes, contradictions, prerequisites, and context risks from recalled experiences."
              icon={<ShieldAlert className="h-4 w-4" />}
            />
            <CardContent className="space-y-4 p-4">
              {recall.isPending ? (
                <div className="space-y-3">
                  <Skeleton className="h-6 w-2/3" />
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : selectedPattern ? (
                <>
                  <div>
                    <p className="text-sm font-semibold text-ink">{selectedPattern.action}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedPattern.failedCount >= 2 ? (
                        <Badge variant="danger">
                          Repeated failure · {selectedPattern.failedCount}×
                        </Badge>
                      ) : selectedPattern.failedCount ? (
                        <Badge variant="warning">Failed {selectedPattern.failedCount}×</Badge>
                      ) : (
                        <Badge variant="success">No recalled failures</Badge>
                      )}
                      {selectedPattern.failedCount > 0 && selectedPattern.successCount > 0 ? (
                        <Badge variant="warning">Conflicting outcomes</Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Failed', value: selectedPattern.failedCount, tone: 'text-rose' },
                      {
                        label: 'Succeeded',
                        value: selectedPattern.successCount,
                        tone: 'text-emerald',
                      },
                      {
                        label: 'Partial',
                        value: selectedPattern.partialCount,
                        tone: 'text-amber',
                      },
                    ].map((outcome) => (
                      <div
                        key={outcome.label}
                        className="rounded-lg border border-line/80 bg-surface/45 px-2.5 py-2 text-center"
                      >
                        <p className={cn('tabular text-lg font-semibold', outcome.tone)}>
                          {outcome.value}
                        </p>
                        <p className="text-[10px] text-muted">{outcome.label}</p>
                      </div>
                    ))}
                  </div>

                  {selectedPattern.failedCount > 0 && selectedPattern.successCount > 0 ? (
                    <Alert tone="warning" title="Context-dependent outcome">
                      This action failed {selectedPattern.failedCount}× and succeeded{' '}
                      {selectedPattern.successCount}× in the recalled history. Compare prerequisites and
                      environment before reusing it.
                    </Alert>
                  ) : null}

                  <div>
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      Evidence incidents · {selectedPattern.incidentIds.size}
                    </p>
                    <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-accent-bright">
                      {Array.from(selectedPattern.incidentIds).join(' · ')}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Contexts: {Array.from(selectedPattern.contexts).join(' · ')}
                    </p>
                  </div>

                  {selectedPattern.prerequisites.size ? (
                    <div>
                      <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-subtle uppercase">
                        <ListChecks className="h-3 w-3 text-cyan" />
                        Prerequisites / dependencies
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {Array.from(selectedPattern.prerequisites).slice(0, 6).map((item) => (
                          <Badge key={item} variant="info">
                            {item}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {selectedPattern.sideEffects.size ? (
                    <div>
                      <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-amber uppercase">
                        <AlertTriangle className="h-3 w-3" />
                        Observed side effects
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {Array.from(selectedPattern.sideEffects).slice(0, 6).map((effect) => (
                          <li key={effect} className="text-xs leading-relaxed text-subtle">
                            • {effect}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {selectedPattern.notes.size || selectedPattern.lessons.size ? (
                    <div className="space-y-2 rounded-xl border border-line/80 bg-surface/40 px-3 py-2.5">
                      {selectedPattern.lessons.size ? (
                        <div>
                          <p className="text-[10px] font-semibold tracking-[0.14em] text-accent-bright uppercase">
                            Retained lesson
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-subtle">
                            {Array.from(selectedPattern.lessons)[0]}
                          </p>
                        </div>
                      ) : null}
                      {selectedPattern.notes.size ? (
                        <div>
                          <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                            Attempt note
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-muted">
                            {Array.from(selectedPattern.notes)[0]}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-line/80 bg-surface/40 px-3 py-2.5">
                    <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
                      {selectedPattern.failedCount
                        ? 'A past failure is evidence of risk, not proof the action will fail in every context. Test against the target incident.'
                        : 'Absence of recalled failures is not evidence that this action is safe. Test against the target incident.'}
                    </p>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    icon={<ArrowRight className="h-3.5 w-3.5" />}
                    onClick={() =>
                      document.getElementById('risk-check-section')?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      })
                    }
                  >
                    Use in context-specific risk check
                  </Button>
                </>
              ) : (
                <EmptyState
                  icon={ShieldAlert}
                  title="No pattern selected"
                  description="Recall remediation patterns to inspect failed actions, outcomes, and context risks."
                  className="border-0 bg-transparent py-6"
                />
              )}
            </CardContent>
          </Card>

          <Card id="risk-check-section" className="scroll-mt-24">
            <CardHeader
              title="Run a context-specific risk check"
              description="Choose a stored incident, then test one or more proposed actions against failure rules and memory."
              icon={<ShieldAlert className="h-4 w-4" />}
            />
            <CardContent className="space-y-4 p-4">
              {incidents.isPending ? (
                <Skeleton className="h-10 w-full" />
              ) : incidents.isError ? (
                <Alert tone="danger" title="Incident list unavailable">
                  {getErrorMessage(incidents.error)}
                </Alert>
              ) : incidents.data?.items.length ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-subtle">Incident context</p>
                  <Select
                    ariaLabel="Select incident for risk check"
                    value={selectedIncidentId}
                    onValueChange={setSelectedIncidentId}
                    options={incidentOptions}
                    placeholder="Select an incident…"
                  />
                </div>
              ) : (
                <EmptyState
                  icon={Database}
                  title="No incidents to assess"
                  description="Context-specific risk checks require a stored incident. Create one in the Incident Workspace first."
                  className="border-0 bg-transparent py-6"
                  action={
                    <Link
                      to="/incidents"
                      className={buttonVariants({ variant: 'primary', size: 'sm' })}
                    >
                      Create incident
                    </Link>
                  }
                />
              )}
            </CardContent>
          </Card>

          {selectedIncidentId ? (
            <RiskCheckPanel
              key={`${selectedIncidentId}-${selectedPattern?.key ?? 'none'}`}
              incidentId={selectedIncidentId}
              suggestedActions={suggestedActions}
            />
          ) : incidents.data?.items.length ? (
            <Card>
              <CardContent className="px-4 py-5 text-center text-xs text-muted">
                Select an incident above to check proposed remediation actions against its context.
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}
