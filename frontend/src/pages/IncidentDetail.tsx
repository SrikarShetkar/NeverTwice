import {
  ArrowLeft,
  BrainCircuit,
  ChevronDown,
  Clock,
  Database,
  FileText,
  History,
  PlayCircle,
  Settings2,
  Sparkles,
  Tag,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { AnalysisPanel } from '../components/analysis/AnalysisPanel'
import { RiskAssessmentCard } from '../components/analysis/RiskAssessmentCard'
import { PageHeader } from '../components/layout/PageHeader'
import { SeverityBadge, StatusBadge } from '../components/domain/Indicators'
import { FeedbackForm } from '../components/incidents/FeedbackForm'
import { RiskCheckPanel } from '../components/incidents/RiskCheckPanel'
import { Button } from '../components/ui/Button'
import { buttonVariants } from '../components/ui/buttonVariants'
import { Card, CardContent } from '../components/ui/Card'
import { Alert, Badge, EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback'
import { Select, Switch } from '../components/ui/Overlays'
import { useToast } from '../components/ui/toastContext'
import { useAnalyzeIncident, useIncident } from '../hooks/queries'
import type { MemoryBudget } from '../lib/types'
import {
  formatDate,
  formatRelative,
  getErrorCode,
  getErrorMessage,
  titleCase,
} from '../lib/utils'

export default function IncidentDetail() {
  const { incidentId } = useParams<{ incidentId: string }>()
  const toast = useToast()
  const incidentQuery = useIncident(incidentId)
  const analyze = useAnalyzeIncident()
  const [includeReflection, setIncludeReflection] = useState(false)
  const [reflectBudget, setReflectBudget] = useState<MemoryBudget>('mid')
  const [feedbackAction, setFeedbackAction] = useState('')
  const [analysisError, setAnalysisError] = useState<{ incidentId: string; message: string } | null>(
    null,
  )

  const detail = incidentQuery.data
  const incident = detail?.incident
  const analyses = detail?.analyses ?? []
  const latestAnalysis = analyses[0]
  const feedbackRecords = detail?.feedback ?? []

  const suggestedActions = useMemo(() => {
    if (!latestAnalysis) return []
    const items = [
      ...latestAnalysis.risky_actions.map((action) => action.action),
      ...latestAnalysis.recommendations
        .filter((recommendation) => recommendation.historically_failed)
        .map((recommendation) => recommendation.action),
    ]
    return Array.from(new Set(items))
  }, [latestAnalysis])

  const topHypothesis = useMemo(() => {
    if (!latestAnalysis) return ''
    const sorted = [...latestAnalysis.root_cause_hypotheses].sort(
      (a, b) => b.confidence - a.confidence,
    )
    return sorted[0]?.hypothesis ?? ''
  }, [latestAnalysis])

  const runAnalysis = async () => {
    if (!incidentId) return
    setAnalysisError(null)
    try {
      await analyze.mutateAsync({
        incidentId,
        payload: { include_reflection: includeReflection, reflect_budget: reflectBudget },
      })
      toast.success('Analysis complete', 'Hindsight recall, risk checks, and guidance were refreshed.')
    } catch (error) {
      const message = getErrorMessage(error)
      setAnalysisError({ incidentId, message })
      toast.error('Analysis failed', message)
    }
  }

  const chooseFeedbackAction = (action: string) => {
    setFeedbackAction(action)
    window.requestAnimationFrame(() => {
      document
        .getElementById('feedback-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  if (incidentQuery.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Loading incident…" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
          <div className="space-y-5">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
      </div>
    )
  }

  if (incidentQuery.isError || !incident) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Incident unavailable"
          actions={
            <Link to="/incidents" className={buttonVariants({ variant: 'secondary', size: 'md' })}>
              <ArrowLeft className="h-4 w-4" />
              Back to workspace
            </Link>
          }
        />
        <ErrorState
          error={incidentQuery.error ?? new Error('The incident could not be found.')}
          onRetry={() => incidentQuery.refetch()}
          title="Could not load this incident"
        />
      </div>
    )
  }

  const errorMessage = analysisError?.incidentId === incident.id ? analysisError.message : null

  return (
    <div className="space-y-6">
      <PageHeader
        title={incident.title}
        description={`${incident.service} · ${incident.environment} · captured ${formatDate(incident.created_at)}`}
        actions={
          <>
            <Link to="/incidents" className={buttonVariants({ variant: 'secondary', size: 'md' })}>
              <ArrowLeft className="h-4 w-4" />
              Workspace
            </Link>
            {latestAnalysis ? (
              <Button
                variant="secondary"
                size="md"
                loading={analyze.isPending}
                icon={<BrainCircuit className="h-4 w-4" />}
                onClick={runAnalysis}
              >
                Re-run analysis
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={incident.severity} />
        <StatusBadge status={incident.status} />
        <Badge variant="muted">
          <span className="font-mono">{incident.id}</span>
        </Badge>
        {incident.tags.map((tag) => (
          <Badge key={tag} variant="muted">
            #{tag}
          </Badge>
        ))}
      </div>

      {errorMessage ? (
        <Alert
          tone="danger"
          title={
            getErrorCode(analyze.error) === 'LLM_CONTEXT_TOO_LARGE'
              ? 'Analysis request too large'
              : 'Analysis failed'
          }
        >
          {getErrorCode(analyze.error) === 'LLM_CONTEXT_TOO_LARGE'
            ? `${errorMessage} Memory context was reduced automatically, but this request still exceeded the model limit. Try re-running without reflection or with fewer/smaller logs.`
            : errorMessage}
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {analyze.isPending ? (
            <Card>
              <CardContent className="space-y-4 py-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
                    <Sparkles className="h-4 w-4 animate-pulse-soft" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-ink">
                      Memory-aware analysis in progress
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      Recalling related experiences, checking failure rules, and generating
                      guidance…
                    </p>
                  </div>
                </div>
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ) : latestAnalysis ? (
            <AnalysisPanel
              analysis={latestAnalysis}
              incident={incident}
              onChooseAction={chooseFeedbackAction}
              onRetryAnalysis={runAnalysis}
              retrying={analyze.isPending}
            />
          ) : (
            <EmptyState
              icon={BrainCircuit}
              title="No analysis yet"
              description="Run a memory-aware analysis to recall related experiences, detect previously failed fixes, assess risk, and generate investigation steps."
              action={
                <Button
                  variant="primary"
                  loading={analyze.isPending}
                  icon={<PlayCircle className="h-4 w-4" />}
                  onClick={runAnalysis}
                >
                  Run analysis
                </Button>
              }
            />
          )}

          <section id="feedback-section" className="scroll-mt-24">
            <FeedbackForm
              key={incident.id}
              incidentId={incident.id}
              defaultAction={feedbackAction}
              defaultRootCause={topHypothesis}
            />
          </section>

          {feedbackRecords.length ? (
            <Card>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel-raised text-accent-bright">
                      <History className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        Recorded outcomes · {feedbackRecords.length}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        Verified engineer feedback stored for this incident.
                      </p>
                    </div>
                  </div>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-3 border-t border-line/70 p-5">
                  {feedbackRecords.map((record) => (
                    <div
                      key={record.id}
                      className="rounded-xl border border-line/80 bg-surface/40 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-ink">{record.attempted_action}</p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            Verified by {record.verified_by} · {formatDate(record.created_at)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={record.status} />
                          <Badge variant={record.memory_synced ? 'success' : 'warning'} dot>
                            {record.memory_synced ? 'Synced to Hindsight' : 'Local only'}
                          </Badge>
                        </div>
                      </div>
                      <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
                        <div>
                          <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                            Actual outcome
                          </p>
                          <p className="mt-1 leading-relaxed text-subtle">
                            {record.actual_outcome}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                            Lessons learned
                          </p>
                          <p className="mt-1 leading-relaxed text-subtle">
                            {record.lessons_learned}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </Card>
          ) : null}

          <Card>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel-raised text-accent-bright">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Incident context</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Submitted symptoms, logs, infrastructure, and versions.
                    </p>
                  </div>
                </div>
                <span className="hidden text-[10px] text-muted sm:inline">
                  Updated {formatRelative(incident.updated_at)}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-5 border-t border-line/70 p-5">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                    Error symptoms
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {incident.error_symptoms.map((symptom) => (
                      <Badge
                        key={symptom}
                        variant="muted"
                        className="py-1 whitespace-normal"
                      >
                        {symptom}
                      </Badge>
                    ))}
                  </div>
                </div>

                {incident.additional_context ? (
                  <Alert tone="neutral" title="Operator context">
                    {incident.additional_context}
                  </Alert>
                ) : null}

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      <FileText className="h-3 w-3" />
                      Log excerpts
                    </p>
                    {incident.logs.length ? (
                      <pre className="max-h-52 overflow-auto rounded-xl border border-line/80 bg-canvas/70 p-3 font-mono text-[11px] leading-relaxed text-subtle">
                        {incident.logs.join('\n')}
                      </pre>
                    ) : (
                      <p className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-xs text-muted">
                        No log excerpts provided.
                      </p>
                    )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-1">
                    <div className="rounded-xl border border-line/80 bg-surface/40 px-3.5 py-2">
                      <p className="flex items-center gap-1.5 py-1 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                        <Database className="h-3 w-3" />
                        Infrastructure
                      </p>
                      {Object.entries(incident.infrastructure_config).length ? (
                        Object.entries(incident.infrastructure_config).map(([key, value]) => (
                          <div
                            key={key}
                            className="flex items-start justify-between gap-3 border-t border-line/50 py-1.5 text-xs"
                          >
                            <span className="font-mono text-muted">{key}</span>
                            <span className="text-right text-subtle">{value || '—'}</span>
                          </div>
                        ))
                      ) : (
                        <p className="border-t border-line/50 py-2 text-xs text-muted">
                          None provided.
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-line/80 bg-surface/40 px-3.5 py-2">
                      <p className="flex items-center gap-1.5 py-1 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                        <Tag className="h-3 w-3" />
                        Software versions
                      </p>
                      {Object.entries(incident.software_versions).length ? (
                        Object.entries(incident.software_versions).map(([key, value]) => (
                          <div
                            key={key}
                            className="flex items-start justify-between gap-3 border-t border-line/50 py-1.5 text-xs"
                          >
                            <span className="font-mono text-muted">{key}</span>
                            <span className="text-right text-subtle">{value || '—'}</span>
                          </div>
                        ))
                      ) : (
                        <p className="border-t border-line/50 py-2 text-xs text-muted">
                          None provided.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </details>
          </Card>
        </div>

        <aside className="space-y-5">
          {latestAnalysis ? (
            <RiskAssessmentCard
              assessment={latestAnalysis.risk_assessment}
              description="Deterministic risk findings for this incident and its recalled history."
            />
          ) : null}

          <Card>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel-raised text-accent-bright">
                    <Settings2 className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Analysis options</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Reflection for the next run.
                    </p>
                  </div>
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-line/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-ink">Include reflection</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      Adds an AI-inferred operational lesson, clearly separated from verified facts.
                    </p>
                  </div>
                  <Switch
                    checked={includeReflection}
                    onCheckedChange={setIncludeReflection}
                    ariaLabel="Include reflection"
                    disabled={analyze.isPending}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-subtle">Reflection budget</p>
                  <Select
                    ariaLabel="Reflection budget"
                    value={reflectBudget}
                    onValueChange={(value) => setReflectBudget(value as MemoryBudget)}
                    disabled={!includeReflection || analyze.isPending}
                    options={[
                      { value: 'low', label: 'Low · fastest' },
                      { value: 'mid', label: 'Mid · balanced' },
                      { value: 'high', label: 'High · most thorough' },
                    ]}
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-muted">
                  Options apply to the next analysis run.
                </p>
                {latestAnalysis ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3 w-3" />
                      Latest {formatRelative(latestAnalysis.created_at)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Database className="h-3 w-3" />
                      {latestAnalysis.memory.retrieved_memories} recalled
                    </span>
                  </div>
                ) : null}
              </div>
            </details>
          </Card>

          {latestAnalysis ? (
            <Card>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel-raised text-accent-bright">
                      <History className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        Analysis history · {analyses.length}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">Previous analysis runs.</p>
                    </div>
                  </div>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-2 border-t border-line/70 p-4">
                  {analyses.slice(0, 5).map((analysis, index) => (
                    <div
                      key={analysis.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-line/70 bg-surface/40 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink">
                          {index === 0 ? 'Latest analysis' : `Analysis ${analyses.length - index}`}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-muted">
                          {formatDate(analysis.created_at)} · {analysis.model}
                        </p>
                      </div>
                      <Badge
                        variant={
                          analysis.risk_assessment.level === 'CRITICAL'
                            ? 'danger'
                            : analysis.risk_assessment.level === 'HIGH'
                              ? 'warning'
                              : 'muted'
                        }
                      >
                        {titleCase(analysis.risk_assessment.level)}
                      </Badge>
                    </div>
                  ))}
                </div>
              </details>
            </Card>
          ) : null}

          <RiskCheckPanel
            key={incident.id}
            incidentId={incident.id}
            suggestedActions={suggestedActions}
            collapsible
          />
        </aside>
      </div>
    </div>
  )
}
