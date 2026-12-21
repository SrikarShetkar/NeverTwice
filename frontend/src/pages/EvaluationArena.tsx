import {
  Activity,
  ArrowRight,
  FlaskConical,
  History,
  Info,
  PlayCircle,
  RefreshCw,
  Scale,
  Sparkles,
} from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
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

import { SystemOutputPanel } from '../components/evaluation/SystemOutputPanel'
import { PageHeader } from '../components/layout/PageHeader'
import { Button } from '../components/ui/Button'
import { buttonVariants } from '../components/ui/buttonVariants'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  Progress,
  Skeleton,
} from '../components/ui/Feedback'
import { Field, Input, SelectInput, Textarea } from '../components/ui/Form'
import { Select, Switch } from '../components/ui/Overlays'
import { useToast } from '../components/ui/toastContext'
import { useCompareEvaluation, useEvaluations, useIncidents } from '../hooks/queries'
import { DEMO_GROUND_TRUTH, DEMO_INCIDENT } from '../lib/demo'
import type {
  EvaluationResult,
  GroundTruth,
  IncidentCreate,
  MetricResult,
} from '../lib/types'
import {
  cn,
  formatDate,
  formatPercent,
  getErrorMessage,
  titleCase,
  toCommaList,
  toLines,
  truncate,
} from '../lib/utils'

const METRIC_LABELS: Record<string, string> = {
  root_cause_identification: 'Root cause identification',
  repeated_failed_fix_rate: 'Repeated failed fix rate',
  contextual_recommendation_appropriateness: 'Contextual recommendation fit',
  historical_evidence_relevance: 'Historical evidence relevance',
  contradiction_detection: 'Contradiction detection',
}

const METRIC_SHORT_LABELS: Record<string, string> = {
  root_cause_identification: 'Root cause',
  repeated_failed_fix_rate: 'Repeated fixes',
  contextual_recommendation_appropriateness: 'Context fit',
  historical_evidence_relevance: 'Evidence F1',
  contradiction_detection: 'Contradiction',
}

const MANUAL_METRIC_LABELS: Record<string, string> = {
  root_cause_clinical_correctness: 'Root-cause clinical correctness',
  remediation_safety_judgment: 'Remediation safety judgment',
  contextual_recommendation_quality: 'Contextual recommendation quality',
  engineer_usefulness: 'Engineer usefulness',
}

type BooleanChoice = 'unspecified' | 'true' | 'false'

function buildGroundTruth(state: {
  expectedRootCause: string
  keywords: string
  failedActions: string
  relevantIds: string
  expectedContradiction: BooleanChoice
  expectedContextMismatch: BooleanChoice
  notes: string
}): GroundTruth | null {
  const keywords = toCommaList(state.keywords)
  const failedActions = toLines(state.failedActions)
  const relevantIds = toCommaList(state.relevantIds)
  const expectedRootCause = state.expectedRootCause.trim() || null
  const notes = state.notes.trim()
  const toBoolean = (value: BooleanChoice) =>
    value === 'unspecified' ? null : value === 'true'

  if (
    !expectedRootCause &&
    !keywords.length &&
    !failedActions.length &&
    !relevantIds.length &&
    state.expectedContradiction === 'unspecified' &&
    state.expectedContextMismatch === 'unspecified' &&
    !notes
  ) {
    return null
  }
  return {
    expected_root_cause: expectedRootCause,
    expected_root_cause_keywords: keywords,
    expected_failed_actions: failedActions,
    expected_contradiction: toBoolean(state.expectedContradiction),
    expected_context_mismatch: toBoolean(state.expectedContextMismatch),
    relevant_incident_ids: relevantIds,
    notes,
  }
}

function MetricDetail({
  name,
  baseline,
  nevertwice,
  delta,
  definition,
}: {
  name: string
  baseline?: MetricResult
  nevertwice?: MetricResult
  delta?: number | null
  definition?: string
}) {
  const higherIsBetter = nevertwice?.higher_is_better ?? baseline?.higher_is_better ?? true
  const deltaValue = delta ?? null
  const improved =
    deltaValue !== null && deltaValue !== 0
      ? higherIsBetter
        ? deltaValue > 0
        : deltaValue < 0
      : null
  const computed = baseline?.status === 'computed' && nevertwice?.status === 'computed'

  return (
    <div className="rounded-xl border border-line/80 bg-surface/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-ink">{METRIC_LABELS[name] ?? titleCase(name)}</p>
          <p className="mt-0.5 text-[11px] text-muted">
            {higherIsBetter ? 'Higher is better' : 'Lower is better'}
          </p>
        </div>
        <Badge
          variant={
            calcBadge(deltaValue, improved)
          }
        >
          {deltaValue === null
            ? 'No delta'
            : `${deltaValue > 0 ? '+' : ''}${Math.round(deltaValue * 100)} pts`}
        </Badge>
      </div>

      {computed ? (
        <div className="mt-4 space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-muted">Stateless baseline</span>
              <span className="tabular text-subtle">{formatPercent(baseline?.value)}</span>
            </div>
            <Progress
              value={(baseline?.value ?? 0) * 100}
              indicatorClassName="bg-muted"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-accent-bright">NeverTwice</span>
              <span className="tabular text-ink">{formatPercent(nevertwice?.value)}</span>
            </div>
            <Progress
              value={(nevertwice?.value ?? 0) * 100}
              indicatorClassName="bg-gradient-to-r from-accent to-cyan"
            />
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-line-strong px-3 py-2 text-xs text-muted">
          Not computed: {nevertwice?.explanation || baseline?.explanation || 'Insufficient labels.'}
        </p>
      )}

      {computed && (nevertwice?.explanation || baseline?.explanation) ? (
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          {nevertwice?.explanation || baseline?.explanation}
        </p>
      ) : null}

      {definition ? (
        <details className="mt-3 text-[11px] text-muted">
          <summary className="cursor-pointer font-medium text-subtle">Metric definition</summary>
          <p className="mt-1.5 leading-relaxed">{definition}</p>
        </details>
      ) : null}
    </div>
  )
}

function calcBadge(
  delta: number | null,
  improved: boolean | null,
): 'success' | 'danger' | 'muted' {
  if (delta === null || improved === null) return 'muted'
  return improved ? 'success' : 'danger'
}

function ResultView({ result }: { result: EvaluationResult }) {
  const metrics = result.metrics
  const metricKeys = Array.from(
    new Set([...Object.keys(metrics.nevertwice), ...Object.keys(metrics.baseline)]),
  )

  const chartData = metricKeys
    .map((key) => {
      const baseline = metrics.baseline[key]
      const nevertwice = metrics.nevertwice[key]
      if (baseline?.value === null || baseline?.value === undefined) return null
      if (nevertwice?.value === null || nevertwice?.value === undefined) return null
      return {
        name: METRIC_SHORT_LABELS[key] ?? truncate(titleCase(key), 14),
        baseline: baseline.value,
        nevertwice: nevertwice.value,
      }
    })
    .filter((item): item is { name: string; baseline: number; nevertwice: number } => item !== null)

  return (
    <div id="result-section" className="scroll-mt-24 space-y-6">
      <Card className="overflow-hidden">
        <div className="border-b border-line/70 bg-gradient-to-r from-accent/[0.08] via-transparent to-cyan/[0.035] px-5 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.16em] text-accent-bright uppercase">
                Evaluation comparison
              </p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-ink">
                Memory-aware vs stateless baseline
              </h2>
              <p className="mt-1 text-xs text-muted">
                Incident <span className="font-mono text-subtle">{result.incident_id}</span> · model{' '}
                <span className="font-mono text-subtle">{result.model}</span> · {formatDate(result.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="accent">NeverTwice</Badge>
              <Badge variant="muted">Stateless baseline</Badge>
            </div>
          </div>
        </div>
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-line/80 bg-surface/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-subtle">Stateless baseline</p>
                {result.baseline.risk_assessment ? (
                  <Badge
                    variant={
                      result.baseline.risk_assessment.level === 'CRITICAL'
                        ? 'danger'
                        : result.baseline.risk_assessment.level === 'HIGH'
                          ? 'warning'
                          : 'muted'
                    }
                  >
                    Risk {result.baseline.risk_assessment.level}
                  </Badge>
                ) : (
                  <Badge variant="muted">No risk score</Badge>
                )}
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">
                {result.baseline.summary}
              </p>
              <p className="mt-2 font-mono text-[10px] text-muted">
                {result.baseline.retrieved_experience_ids.length} historical experience IDs cited
              </p>
            </div>
            <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-accent-bright">NeverTwice</p>
                {result.nevertwice.risk_assessment ? (
                  <Badge
                    variant={
                      result.nevertwice.risk_assessment.level === 'CRITICAL'
                        ? 'danger'
                        : result.nevertwice.risk_assessment.level === 'HIGH'
                          ? 'warning'
                          : 'muted'
                    }
                  >
                    Risk {result.nevertwice.risk_assessment.level}
                  </Badge>
                ) : (
                  <Badge variant="muted">No risk score</Badge>
                )}
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted">
                {result.nevertwice.summary}
              </p>
              <p className="mt-2 font-mono text-[10px] text-muted">
                {result.nevertwice.retrieved_experience_ids.length} historical experience IDs cited
              </p>
            </div>
          </div>

          {result.notes.length ? (
            <Alert tone="neutral" title="Evaluation notes">
              <ul className="space-y-1">
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {result.ground_truth ? (
            <details className="rounded-xl border border-line/80 bg-surface/40 px-3.5 py-3">
              <summary className="cursor-pointer text-xs font-medium text-subtle">
                Ground truth supplied for this run
              </summary>
              <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                    Expected root cause
                  </p>
                  <p className="mt-1 leading-relaxed text-subtle">
                    {result.ground_truth.expected_root_cause || 'Not supplied'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                    Labels
                  </p>
                  <ul className="mt-1 space-y-1 text-subtle">
                    <li>Expected contradiction: {String(result.ground_truth.expected_contradiction)}</li>
                    <li>Expected context mismatch: {String(result.ground_truth.expected_context_mismatch)}</li>
                    <li>Relevant IDs: {result.ground_truth.relevant_incident_ids.join(', ') || '—'}</li>
                    {result.ground_truth.notes ? <li>Notes: {result.ground_truth.notes}</li> : null}
                  </ul>
                </div>
              </div>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Scored comparison"
          description="Rule-based metrics computed from the supplied ground truth. Missing labels remain not computed."
          icon={<Scale className="h-4 w-4" />}
          action={
            <Badge variant="muted">
              {chartData.length} computed metric{chartData.length === 1 ? '' : 's'}
            </Badge>
          }
        />
        <CardContent className="space-y-5">
          {chartData.length ? (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#22304b" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#aab7ce', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 1]}
                    tickFormatter={(value: number) => `${Math.round(value * 100)}%`}
                    tick={{ fill: '#98a7c0', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ChartTooltip
                    contentStyle={{
                      background: '#111a2b',
                      border: '1px solid #34486c',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: '#e8edf7' }}
                  />
                  <Bar
                    dataKey="baseline"
                    name="Stateless baseline"
                    fill="#98a7c0"
                    radius={[4, 4, 0, 0]}
                    barSize={18}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="nevertwice"
                    name="NeverTwice"
                    fill="#a78bfa"
                    radius={[4, 4, 0, 0]}
                    barSize={18}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Alert tone="warning" title="No scored metrics could be computed">
              Provide ground-truth labels for the incident to populate root-cause, failed-fix, and evidence
              metrics.
            </Alert>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {metricKeys.map((key) => (
              <MetricDetail
                key={key}
                name={key}
                baseline={metrics.baseline[key]}
                nevertwice={metrics.nevertwice[key]}
                delta={metrics.deltas[key]}
                definition={metrics.metric_definitions[key]}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Manual assessment required"
          description="These dimensions are not automatically scored by the evaluation service."
          icon={<Info className="h-4 w-4" />}
        />
        <CardContent>
          {metrics.manual_assessment.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {metrics.manual_assessment.map((metric) => (
                <div
                  key={metric.name}
                  className="rounded-xl border border-line/80 bg-surface/40 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink">
                      {MANUAL_METRIC_LABELS[metric.name] ?? titleCase(metric.name)}
                    </p>
                    <Badge variant="warning">{titleCase(metric.status)}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">{metric.explanation}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted">No manual assessment metrics were returned.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="System outputs · side by side"
          description="Inspect each system's full reasoning output, citations, failed-action handling, cautions, and verification steps for the identical incident."
          icon={<Sparkles className="h-4 w-4" />}
          action={
            <Badge variant="muted">
              {result.baseline.retrieved_experience_ids.length} vs{' '}
              {result.nevertwice.retrieved_experience_ids.length} memory citations
            </Badge>
          }
        />
        <CardContent className="p-4">
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-line/80 bg-surface/30 p-4">
              <SystemOutputPanel output={result.baseline} />
            </div>
            <div className="min-w-0 rounded-xl border border-accent/30 bg-accent/[0.025] p-4">
              <SystemOutputPanel output={result.nevertwice} />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export default function EvaluationArena() {
  const toast = useToast()
  const evaluations = useEvaluations(20)
  const incidents = useIncidents(100)
  const compare = useCompareEvaluation()
  const [source, setSource] = useState<'demo' | 'stored'>('demo')
  const [storedIncidentId, setStoredIncidentId] = useState('')
  const [includeReflection, setIncludeReflection] = useState(false)
  const [expectedRootCause, setExpectedRootCause] = useState(
    DEMO_GROUND_TRUTH.expected_root_cause ?? '',
  )
  const [keywords, setKeywords] = useState(DEMO_GROUND_TRUTH.expected_root_cause_keywords.join(', '))
  const [failedActions, setFailedActions] = useState(DEMO_GROUND_TRUTH.expected_failed_actions.join('\n'))
  const [relevantIds, setRelevantIds] = useState(DEMO_GROUND_TRUTH.relevant_incident_ids.join(', '))
  const [expectedContradiction, setExpectedContradiction] = useState<BooleanChoice>('true')
  const [expectedContextMismatch, setExpectedContextMismatch] = useState<BooleanChoice>('true')
  const [notes, setNotes] = useState(DEMO_GROUND_TRUTH.notes)
  const [formError, setFormError] = useState('')
  const [activeResult, setActiveResult] = useState<EvaluationResult | null>(null)

  const results = evaluations.data?.items ?? []
  const displayResult = activeResult ?? results[0] ?? null
  const groundTruthLabelCount =
    [
      expectedRootCause,
      keywords,
      failedActions,
      relevantIds,
      notes,
    ].filter((value) => value.trim().length > 0).length +
    (expectedContradiction !== 'unspecified' ? 1 : 0) +
    (expectedContextMismatch !== 'unspecified' ? 1 : 0)
  const incidentOptions = useMemo(
    () => [
      { value: '', label: 'Select a stored incident…' },
      ...(incidents.data?.items ?? []).map((incident) => ({
        value: incident.id,
        label: `${truncate(incident.title, 42)} · ${incident.service}`,
      })),
    ],
    [incidents.data],
  )

  const applyDemoGroundTruth = () => {
    setExpectedRootCause(DEMO_GROUND_TRUTH.expected_root_cause ?? '')
    setKeywords(DEMO_GROUND_TRUTH.expected_root_cause_keywords.join(', '))
    setFailedActions(DEMO_GROUND_TRUTH.expected_failed_actions.join('\n'))
    setRelevantIds(DEMO_GROUND_TRUTH.relevant_incident_ids.join(', '))
    setExpectedContradiction('true')
    setExpectedContextMismatch('true')
    setNotes(DEMO_GROUND_TRUTH.notes)
  }

  const clearGroundTruth = () => {
    setExpectedRootCause('')
    setKeywords('')
    setFailedActions('')
    setRelevantIds('')
    setExpectedContradiction('unspecified')
    setExpectedContextMismatch('unspecified')
    setNotes('')
  }

  const handleSourceChange = (value: string) => {
    const next = value as 'demo' | 'stored'
    setSource(next)
    setStoredIncidentId('')
    setFormError('')
    if (next === 'demo') applyDemoGroundTruth()
    else clearGroundTruth()
  }

  const handleCompare = async (event: FormEvent) => {
    event.preventDefault()
    if (source === 'stored' && !storedIncidentId) {
      setFormError('Select a stored incident, or switch to the synthetic demo scenario.')
      return
    }
    setFormError('')
    const groundTruth = buildGroundTruth({
      expectedRootCause,
      keywords,
      failedActions,
      relevantIds,
      expectedContradiction,
      expectedContextMismatch,
      notes,
    })
    try {
      const result = await compare.mutateAsync({
        ...(source === 'demo'
          ? { incident: DEMO_INCIDENT as IncidentCreate }
          : { incident_id: storedIncidentId }),
        ground_truth: groundTruth,
        include_reflection: includeReflection,
      })
      setActiveResult(result)
      toast.success('Evaluation complete', 'Baseline and NeverTwice were compared on the same incident.')
    } catch (error) {
      setFormError(getErrorMessage(error))
      toast.error('Evaluation failed', getErrorMessage(error))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Controlled evaluation"
        title="Evaluation Arena"
        description="Run the stateless baseline and memory-aware NeverTwice on the identical incident and inspect rule-based metrics, risk differences, and evidence-backed outputs."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              icon={<RefreshCw className="h-4 w-4" />}
              onClick={() => evaluations.refetch()}
            >
              Refresh runs
            </Button>
            <Link to="/demo" className={buttonVariants({ variant: 'secondary', size: 'md' })}>
              <PlayCircle className="h-4 w-4" />
              Guided demo
            </Link>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_410px]">
        <div className="order-2 min-w-0 space-y-6 xl:order-1">
          {compare.isPending ? (
            <Card>
              <CardContent className="space-y-5 py-10">
                <div className="flex flex-col items-center text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-accent-bright">
                    <FlaskConical className="h-5 w-5 animate-pulse-soft" />
                  </div>
                  <h2 className="mt-4 text-base font-semibold text-ink">Running both systems</h2>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted">
                    The stateless baseline and NeverTwice are analyzing the identical incident. The
                    memory-aware path also recalls Hindsight experiences and runs deterministic risk checks.
                  </p>
                </div>
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ) : compare.isError ? (
            <ErrorState
              error={compare.error}
              title="Comparison did not complete"
              onRetry={() => {
                const form = document.querySelector<HTMLFormElement>('#evaluation-form')
                form?.requestSubmit()
              }}
            />
          ) : displayResult ? (
            <>
              {activeResult ? null : (
                <Alert tone="info" title="Showing the most recent stored evaluation">
                  Select a run from the history or configure a new comparison to replace this view.
                </Alert>
              )}
              <ResultView result={displayResult} />
            </>
          ) : (
            <EmptyState
              icon={FlaskConical}
              title="No evaluation runs yet"
              description="Configure an incident and optional ground-truth labels in the comparison panel. Both systems will receive the same incident; only NeverTwice retrieves memory."
              action={
                <Button
                  variant="primary"
                  icon={<ArrowRight className="h-4 w-4" />}
                  onClick={() =>
                    document.getElementById('evaluation-form')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    })
                  }
                >
                  Configure comparison
                </Button>
              }
              className="py-16"
            />
          )}
        </div>

        <div className="order-1 space-y-6 xl:order-2">
          <Card id="evaluation-form" className="scroll-mt-24">
            <CardHeader
              title="New comparison"
              description="Identical incident, optional ground truth, and an explicit reflection toggle."
              icon={<FlaskConical className="h-4 w-4" />}
            />
            <CardContent>
              <form onSubmit={handleCompare} className="space-y-4">
                <Field label="Incident source" htmlFor="evaluation-source">
                  <Select
                    ariaLabel="Incident source"
                    value={source}
                    onValueChange={handleSourceChange}
                    options={[
                      { value: 'demo', label: 'Synthetic Redis OOM scenario' },
                      { value: 'stored', label: 'Stored incident' },
                    ]}
                  />
                </Field>

                {source === 'demo' ? (
                  <div className="rounded-xl border border-accent/20 bg-accent/[0.04] px-3.5 py-3">
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-accent-bright uppercase">
                      Demo scenario
                    </p>
                    <p className="mt-1 text-xs font-medium text-ink">{DEMO_INCIDENT.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      {DEMO_INCIDENT.service} · {DEMO_INCIDENT.environment} · Redis {DEMO_INCIDENT.software_versions.redis}
                    </p>
                  </div>
                ) : (
                  <Field label="Stored incident" htmlFor="evaluation-incident" required>
                    {incidents.isPending ? (
                      <Skeleton className="h-10 w-full" />
                    ) : incidents.data?.items.length ? (
                      <Select
                        ariaLabel="Stored incident"
                        value={storedIncidentId}
                        onValueChange={setStoredIncidentId}
                        options={incidentOptions}
                        placeholder="Select a stored incident…"
                      />
                    ) : (
                      <Alert tone="warning" title="No stored incidents">
                        Create an incident in the workspace first, or use the synthetic demo scenario.{' '}
                        <Link to="/incidents" className="underline">
                          Open workspace
                        </Link>
                      </Alert>
                    )}
                  </Field>
                )}

                <div className="flex items-start justify-between gap-3 rounded-xl border border-line/80 bg-surface/40 px-3.5 py-3">
                  <div>
                    <p className="text-xs font-medium text-ink">Include Hindsight reflection</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      Adds an AI-inferred lesson to NeverTwice only; the baseline remains stateless.
                    </p>
                  </div>
                  <Switch
                    checked={includeReflection}
                    onCheckedChange={setIncludeReflection}
                    ariaLabel="Include reflection in evaluation"
                    disabled={compare.isPending}
                  />
                </div>

                <details className="rounded-xl border border-line/80 bg-surface/40">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-3 text-xs font-medium text-subtle [&::-webkit-details-marker]:hidden">
                    <span>
                      Advanced · ground-truth labels
                      <span className="ml-1.5 font-normal text-muted">(optional, scoring only)</span>
                    </span>
                    <Badge variant={groundTruthLabelCount ? 'accent' : 'muted'}>
                      {groundTruthLabelCount ? `${groundTruthLabelCount} labels set` : 'No labels'}
                    </Badge>
                  </summary>
                  <div className="space-y-4 border-t border-line/70 p-3.5">
                    <p className="text-[11px] leading-relaxed text-muted">
                      Labels are used only by the evaluation service to score the two outputs. They are
                      never sent to either agent's reasoning prompt.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px]"
                        onClick={applyDemoGroundTruth}
                      >
                        Load demo labels
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[11px]"
                        onClick={clearGroundTruth}
                      >
                        Clear labels
                      </Button>
                    </div>

                    <Field label="Expected root cause" htmlFor="eval-root-cause">
                      <Textarea
                        id="eval-root-cause"
                        value={expectedRootCause}
                        onChange={(event) => setExpectedRootCause(event.target.value)}
                        rows={3}
                        placeholder="Session keys without TTL share the cluster…"
                      />
                    </Field>

                    <Field
                      label="Expected root-cause keywords"
                      htmlFor="eval-keywords"
                      hint="Comma-separated signals used by the root-cause metric."
                    >
                      <Input
                        id="eval-keywords"
                        value={keywords}
                        onChange={(event) => setKeywords(event.target.value)}
                        placeholder="maxmemory, session, ttl, allkeys-lru"
                        autoComplete="off"
                      />
                    </Field>

                    <Field
                      label="Known failed actions"
                      htmlFor="eval-failed-actions"
                      hint="One per line. Penalizes unlabeled repetition."
                    >
                      <Textarea
                        id="eval-failed-actions"
                        value={failedActions}
                        onChange={(event) => setFailedActions(event.target.value)}
                        rows={2}
                        placeholder={'Restart Redis pods\nSet maxmemory-policy allkeys-lru'}
                      />
                    </Field>

                    <Field
                      label="Relevant experience IDs"
                      htmlFor="eval-relevant-ids"
                      hint="Comma-separated IDs used for evidence relevance F1."
                    >
                      <Input
                        id="eval-relevant-ids"
                        value={relevantIds}
                        onChange={(event) => setRelevantIds(event.target.value)}
                        placeholder="syn-redis-eviction-001, syn-redis-eviction-002"
                        autoComplete="off"
                      />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Contradiction expected" htmlFor="eval-contradiction">
                        <SelectInput
                          id="eval-contradiction"
                          value={expectedContradiction}
                          onChange={(event) =>
                            setExpectedContradiction(event.target.value as BooleanChoice)
                          }
                        >
                          <option value="unspecified">Not specified</option>
                          <option value="true">Expected</option>
                          <option value="false">Not expected</option>
                        </SelectInput>
                      </Field>
                      <Field label="Context mismatch" htmlFor="eval-mismatch">
                        <SelectInput
                          id="eval-mismatch"
                          value={expectedContextMismatch}
                          onChange={(event) =>
                            setExpectedContextMismatch(event.target.value as BooleanChoice)
                          }
                        >
                          <option value="unspecified">Not specified</option>
                          <option value="true">Expected</option>
                          <option value="false">Not expected</option>
                        </SelectInput>
                      </Field>
                    </div>

                    <Field label="Ground-truth notes" htmlFor="eval-notes">
                      <Textarea
                        id="eval-notes"
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        rows={2}
                        placeholder="Why these labels apply to the scenario."
                      />
                    </Field>
                  </div>
                </details>

                {formError ? <Alert tone="danger">{formError}</Alert> : null}

                <div className="rounded-xl border border-line/80 bg-surface/40 px-3.5 py-3">
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan" />
                    Manual quality dimensions are never invented or auto-filled. They remain explicitly marked
                    as requiring human assessment.
                  </p>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  loading={compare.isPending}
                  icon={<Activity className="h-4 w-4" />}
                >
                  Run comparison
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Recent runs"
              description="Stored evaluation results, newest first."
              icon={<History className="h-4 w-4" />}
              action={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh evaluation runs"
                  onClick={() => evaluations.refetch()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              }
            />
            <CardContent>
              {evaluations.isPending ? (
                <div className="space-y-2.5">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : evaluations.isError ? (
                <Alert tone="danger" title="Evaluation history unavailable">
                  {getErrorMessage(evaluations.error)}
                </Alert>
              ) : results.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No runs stored"
                  description="Completed comparisons will be listed here."
                  className="border-0 bg-transparent py-6"
                />
              ) : (
                <div className="space-y-2">
                  {results.map((result) => {
                    const active = displayResult?.id === result.id
                    return (
                      <button
                        key={result.id}
                        type="button"
                        onClick={() => {
                          setActiveResult(result)
                          window.requestAnimationFrame(() =>
                            document.getElementById('result-section')?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'start',
                            }),
                          )
                        }}
                        className={cn(
                          'flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors',
                          active
                            ? 'border-accent/40 bg-accent/[0.06]'
                            : 'border-line/70 bg-surface/40 hover:border-line-strong hover:bg-panel-raised/50',
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-ink">
                            {truncate(result.incident_id, 30)}
                          </p>
                          <p className="mt-1 text-[10px] text-muted">
                            {formatDate(result.created_at)} · {result.model}
                          </p>
                          <p className="mt-1 text-[10px] text-muted">
                            Risk: baseline {result.baseline.risk_assessment?.level ?? '—'} → NeverTwice{' '}
                            {result.nevertwice.risk_assessment?.level ?? '—'}
                          </p>
                        </div>
                        <ArrowRight
                          className={cn(
                            'mt-0.5 h-3.5 w-3.5 shrink-0',
                            active ? 'text-accent-bright' : 'text-muted',
                          )}
                        />
                      </button>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
