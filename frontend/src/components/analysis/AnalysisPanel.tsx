import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Database,
  FileSearch,
  Layers,
  MessageSquarePlus,
  Quote,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react'

import type {
  AnalysisResponse,
  EvidenceItem,
  IncidentRecord,
  Recommendation,
  RiskFinding,
  RootCauseHypothesis,
} from '../../lib/types'
import { cn, titleCase } from '../../lib/utils'
import { ExperienceCard } from '../domain/ExperienceCard'
import { ConfidenceBar, EvidenceSourceBadge, RiskBadge } from '../domain/Indicators'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Alert, Badge, EmptyState } from '../ui/Feedback'

function EvidenceList({ evidence }: { evidence: EvidenceItem[] }) {
  return (
    <div className="space-y-2">
      {evidence.map((item, index) => (
        <div
          key={`${item.source}-${item.incident_id ?? index}-${index}`}
          className="rounded-lg border border-line/70 bg-surface/40 px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <EvidenceSourceBadge source={item.source} />
            {item.incident_id ? (
              <span className="font-mono text-[10px] text-accent-bright">{item.incident_id}</span>
            ) : null}
            {item.memory_fact_id ? (
              <span className="font-mono text-[10px] text-muted">{item.memory_fact_id}</span>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-subtle">{item.description}</p>
          {item.observation ? (
            <p className="mt-1 text-[11px] text-muted">Observation: {item.observation}</p>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function RecommendationCard({
  recommendation,
  onChooseAction,
}: {
  recommendation: Recommendation
  onChooseAction?: (action: string) => void
}) {
  const historicalVariant =
    recommendation.historical_status === 'failed'
      ? 'danger'
      : recommendation.historical_status === 'successful'
        ? 'success'
        : recommendation.historical_status === 'mixed'
          ? 'warning'
          : 'muted'

  return (
    <Card
      className={cn(
        'overflow-hidden',
        recommendation.historically_failed
          ? 'border-rose/30 bg-rose/[0.025]'
          : recommendation.risk_level === 'CRITICAL' || recommendation.risk_level === 'HIGH'
            ? 'border-amber/25'
            : '',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              'tabular flex h-7 w-9 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold',
              recommendation.historically_failed
                ? 'border-rose/35 bg-rose/10 text-rose'
                : 'border-accent/25 bg-accent/10 text-accent-bright',
            )}
          >
            P{recommendation.priority}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-snug text-ink">
              {recommendation.action}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <RiskBadge level={recommendation.risk_level} />
              <Badge variant={historicalVariant}>
                Historical: {titleCase(recommendation.historical_status)}
              </Badge>
              {recommendation.historically_failed ? (
                <Badge variant="danger">
                  <Ban className="h-3 w-3" />
                  Previously failed
                </Badge>
              ) : null}
            </div>
          </div>
        </div>
        {onChooseAction ? (
          <Button
            variant="outline"
            size="sm"
            icon={<MessageSquarePlus className="h-3.5 w-3.5" />}
            onClick={() => onChooseAction(recommendation.action)}
          >
            Use in feedback
          </Button>
        ) : null}
      </div>

      <div className="space-y-4 border-t border-line/70 px-4 py-4">
        <p className="text-sm leading-relaxed text-subtle">{recommendation.rationale}</p>

        {recommendation.historically_failed ? (
          <Alert tone="danger" title="This action already failed in comparable history">
            Treat it as a known negative signal, not a candidate to repeat without new evidence.
          </Alert>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2">
          {recommendation.prerequisites.length ? (
            <div className="rounded-xl border border-cyan/15 bg-cyan/[0.035] p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-cyan">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Prerequisites
              </p>
              <ul className="mt-2 space-y-1.5">
                {recommendation.prerequisites.map((item) => (
                  <li key={item} className="text-xs leading-relaxed text-subtle">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {recommendation.verification_steps.length ? (
            <div className="rounded-xl border border-emerald/15 bg-emerald/[0.035] p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald">
                <FileSearch className="h-3.5 w-3.5" />
                Verify before and after
              </p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                {recommendation.verification_steps.map((item) => (
                  <li key={item} className="text-xs leading-relaxed text-subtle">
                    {item}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>

        {recommendation.cautions.length ? (
          <div className="rounded-xl border border-amber/15 bg-amber/[0.04] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber">
              <AlertTriangle className="h-3.5 w-3.5" />
              Cautions
            </p>
            <ul className="mt-2 space-y-1.5">
              {recommendation.cautions.map((item) => (
                <li key={item} className="text-xs leading-relaxed text-subtle">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {recommendation.evidence.length ? (
          <details className="group rounded-xl border border-line/70 bg-surface/30">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium text-muted [&::-webkit-details-marker]:hidden">
              <span>Supporting evidence · {recommendation.evidence.length}</span>
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-line/70 p-3">
              <EvidenceList evidence={recommendation.evidence} />
            </div>
          </details>
        ) : null}
      </div>
    </Card>
  )
}

function HypothesisCard({
  hypothesis,
  index,
}: {
  hypothesis: RootCauseHypothesis
  index: number
}) {
  return (
    <details
      open={index === 0}
      className="group rounded-xl border border-line/80 bg-surface/40 transition-colors open:border-accent/25"
    >
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-accent/25 bg-accent/10 font-mono text-[10px] text-accent-bright">
            {index + 1}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-medium leading-snug text-ink">
              {hypothesis.hypothesis}
            </h3>
            <ConfidenceBar confidence={hypothesis.confidence} className="mt-2" />
          </div>
        </div>
        <Quote className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-line/70 px-4 py-4">
        <p className="text-sm leading-relaxed text-subtle">{hypothesis.rationale}</p>
        <div>
          <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-emerald uppercase">
            Supporting evidence
          </p>
          <EvidenceList evidence={hypothesis.supporting_evidence} />
        </div>
        {hypothesis.contradicting_evidence.length ? (
          <div>
            <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-amber uppercase">
              Contradicting evidence
            </p>
            <EvidenceList evidence={hypothesis.contradicting_evidence} />
          </div>
        ) : null}
      </div>
    </details>
  )
}

function ContradictionList({ contradictions }: { contradictions: RiskFinding[] }) {
  if (!contradictions.length) return null
  return (
    <div className="space-y-2">
      {contradictions.map((finding, index) => (
        <div
          key={`${finding.rule_id}-${index}`}
          className="rounded-xl border border-amber/20 bg-amber/[0.035] p-3.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge level={finding.level} />
            <span className="text-xs font-medium text-ink">{titleCase(finding.category)}</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-subtle">{finding.description}</p>
          {finding.related_incident_ids.length ? (
            <p className="mt-1.5 font-mono text-[10px] text-muted">
              {finding.related_incident_ids.join(' · ')}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function relevanceForIncident(
  incident: IncidentRecord | undefined,
  retrieved: AnalysisResponse['historical_experiences_used'][number],
) {
  if (!incident) return { score: 0, label: 'No incident context', relevant: true }
  const exp = retrieved.experience
  let score = 0
  const reasons: string[] = []
  if (exp.service === incident.service) {
    score += 3
    reasons.push('same service')
  }
  if (exp.environment === incident.environment) {
    score += 2
    reasons.push('same env')
  }
  const overlap = incident.error_symptoms.filter((s) => exp.error_symptoms.includes(s)).length
  if (overlap > 0) {
    score += Math.min(2, overlap)
    reasons.push(`${overlap} symptom match${overlap === 1 ? '' : 'es'}`)
  }
  const incInfra = incident.infrastructure_config || {}
  const expInfra = exp.infrastructure_config || {}
  const infraOverlap = Object.keys(incInfra).filter(
    (key) => incInfra[key] && expInfra[key] && incInfra[key] === expInfra[key],
  )
  if (infraOverlap.length > 0) {
    score += 1
    reasons.push('infra match')
  }
  return { score, label: reasons.length ? reasons.join(', ') : 'different context', relevant: score >= 3 }
}

export function AnalysisPanel({
  analysis,
  incident,
  onChooseAction,
  onRetryAnalysis,
  retrying = false,
}: {
  analysis: AnalysisResponse
  incident?: IncidentRecord
  onChooseAction?: (action: string) => void
  onRetryAnalysis?: () => void
  retrying?: boolean
}) {
  const hypotheses = [...analysis.root_cause_hypotheses].sort(
    (a, b) => b.confidence - a.confidence,
  )
  const recommendations = [...analysis.recommendations].sort((a, b) => a.priority - b.priority)
  const warningCount =
    analysis.contradictions.length +
    analysis.contradiction_notes.length +
    analysis.missing_evidence.length
  const annotatedExperiences = analysis.historical_experiences_used.map((retrieved, index) => ({
    retrieved,
    index,
    ...relevanceForIncident(incident, retrieved),
  }))
  const relevantExperiences = annotatedExperiences.filter((item) => item.relevant)
  const otherExperiences = annotatedExperiences.filter((item) => !item.relevant)

  const renderExperience = (item: (typeof annotatedExperiences)[number]) => (
    <div
      key={`${item.retrieved.experience.incident_id}-${item.index}`}
      className="space-y-1.5"
    >
      <div className="flex flex-wrap items-center gap-2 px-1">
        <Badge variant={item.relevant ? 'success' : 'muted'}>
          {item.relevant ? 'Relevant to this incident' : 'Different context'}
        </Badge>
        <span className="text-[10px] text-muted">{item.label}</span>
      </div>
      <ExperienceCard retrieved={item.retrieved} />
    </div>
  )

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden">
        <div className="bg-gradient-to-r from-accent/[0.07] via-transparent to-cyan/[0.035] px-5 py-5">
          <p className="text-[10px] font-semibold tracking-[0.16em] text-muted uppercase">
            Operator summary
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink">{analysis.summary}</p>
        </div>
        <details className="group border-t border-line/70">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-[11px] text-muted [&::-webkit-details-marker]:hidden">
            <span>Analysis provenance and memory counts</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-line/60 px-5 py-4 text-[11px] text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent">
                <Sparkles className="h-3 w-3" />
                {analysis.model}
              </Badge>
              <Badge variant="muted">Analysis {analysis.id.slice(0, 12)}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-accent-bright" />
                Bank <span className="font-mono text-subtle">{analysis.memory.bank_id}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-cyan" />
                {analysis.memory.retrieved_memories} raw →{' '}
                {analysis.memory.deduped_experiences ?? analysis.memory.relevant_experiences}{' '}
                deduped →{' '}
                {analysis.memory.llm_context_experiences ??
                  analysis.historical_experiences_used.length}{' '}
                to model ({analysis.memory.cited_experience_ids?.length ?? 0} cited)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber" />
                Reflection {analysis.memory.reflection_included ? 'included' : 'not requested'}
              </span>
            </div>
          </div>
        </details>
      </Card>

      {analysis.provenance_warnings.length ? (
        <Alert tone="warning" title="Provenance warnings">
          <ul className="space-y-1">
            {analysis.provenance_warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {warningCount ? (
        <Card>
          <CardHeader
            title="Risk warnings"
            description="Conflicting history and missing evidence are surfaced rather than averaged away."
            icon={<AlertTriangle className="h-4 w-4" />}
            action={<Badge variant="warning">{warningCount}</Badge>}
          />
          <CardContent className="space-y-4">
            <ContradictionList contradictions={analysis.contradictions} />
            {analysis.contradiction_notes.length ? (
              <ul className="space-y-1.5">
                {analysis.contradiction_notes.map((note) => (
                  <li
                    key={note}
                    className="flex items-start gap-2 text-xs leading-relaxed text-subtle"
                  >
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
                    {note}
                  </li>
                ))}
              </ul>
            ) : null}
            {analysis.missing_evidence.length ? (
              <div>
                <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                  Missing evidence
                </p>
                <ul className="space-y-2">
                  {analysis.missing_evidence.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 text-xs leading-relaxed text-subtle"
                    >
                      <CircleHelp className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Root cause"
          description="Ranked hypotheses supported by the incident and recalled experience."
          icon={<CircleHelp className="h-4 w-4" />}
          action={<Badge variant="muted">{hypotheses.length} ranked</Badge>}
        />
        <CardContent className="space-y-3">
          {hypotheses.length ? (
            hypotheses.map((hypothesis, index) => (
              <HypothesisCard
                key={`${hypothesis.hypothesis}-${index}`}
                hypothesis={hypothesis}
                index={index}
              />
            ))
          ) : (
            <EmptyState
              icon={CircleHelp}
              title="No root-cause hypotheses"
              description="The analysis did not return a ranked root-cause hypothesis."
              className="py-6"
            />
          )}
        </CardContent>
      </Card>

      <section className="space-y-3" aria-label="Recommended investigation steps">
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2 className="text-sm font-semibold text-ink">Recommended investigation steps</h2>
            <p className="mt-0.5 text-xs text-muted">
              Advisory actions with historical outcomes, prerequisites, and verification checks.
            </p>
          </div>
          <Badge variant="muted">{recommendations.length} returned</Badge>
        </div>
        {recommendations.length ? (
          recommendations.map((recommendation) => (
            <RecommendationCard
              key={`${recommendation.action}-${recommendation.priority}`}
              recommendation={recommendation}
              onChooseAction={onChooseAction}
            />
          ))
        ) : (
          <div className="space-y-3">
            <EmptyState
              icon={ShieldAlert}
              title="No recommendations returned"
              description={`${analysis.summary} Do not infer that an unmentioned action is safe; gather the evidence below or re-run analysis.`}
              className="py-8"
              action={
                onRetryAnalysis ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={retrying}
                    onClick={onRetryAnalysis}
                  >
                    Re-run analysis
                  </Button>
                ) : undefined
              }
            />
            {analysis.missing_evidence.length ? (
              <Alert tone="warning" title="Evidence needed before guidance">
                <ul className="list-disc space-y-1 pl-4">
                  {analysis.missing_evidence.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </div>
        )}
      </section>

      <details className="group rounded-2xl border border-line/90 bg-panel/80 shadow-panel">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <div>
            <p className="text-sm font-semibold text-ink">
              Memory used in this analysis · {analysis.historical_experiences_used.length}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Recalled experiences with provenance and relevance to this incident.
            </p>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t border-line/70 p-5">
          {annotatedExperiences.length ? (
            <>
              {(relevantExperiences.length ? relevantExperiences : annotatedExperiences).map(
                renderExperience,
              )}
              {relevantExperiences.length > 0 && otherExperiences.length > 0 ? (
                <details className="rounded-xl border border-line/80 bg-surface/30">
                  <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-muted hover:text-ink">
                    Show {otherExperiences.length} other recalled experience
                    {otherExperiences.length === 1 ? '' : 's'} (different context)
                  </summary>
                  <div className="space-y-4 border-t border-line/70 px-4 py-4">
                    {otherExperiences.map(renderExperience)}
                  </div>
                </details>
              ) : null}
              {relevantExperiences.length === 0 ? (
                <p className="px-1 text-[11px] text-muted">
                  No recalled experiences matched this incident's service, environment, or
                  symptoms; retrieved context is shown for transparency.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-xs leading-relaxed text-muted">
              Hindsight recall returned no prior incidents for this context. Guidance relies on
              current observations and model inference only.
            </p>
          )}

          {analysis.reflection ? (
            <div className="space-y-3 border-t border-line/70 pt-4">
              <Alert tone="info" title="AI-inferred reflection, not a verified fact">
                {analysis.reflection.disclaimer}
              </Alert>
              <p className="text-sm leading-relaxed text-subtle">{analysis.reflection.text}</p>
              {analysis.reflection.based_on_memories.length ? (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                    Based on {analysis.reflection.based_on_memories.length} recalled memories
                  </p>
                  {analysis.reflection.based_on_memories.map((memory) => (
                    <div
                      key={memory.id}
                      className="rounded-lg border border-line/80 bg-surface/45 px-3 py-2.5"
                    >
                      <p className="text-xs leading-relaxed text-subtle">{memory.text}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-muted">
                        {memory.type ? <Badge variant="muted">{memory.type}</Badge> : null}
                        {memory.incident_id ? (
                          <span className="font-mono text-accent-bright">{memory.incident_id}</span>
                        ) : null}
                        {memory.document_id ? (
                          <span className="font-mono">{memory.document_id}</span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="text-[11px] text-muted">
                Bank {analysis.reflection.bank_id} · Reflected{' '}
                {new Date(analysis.reflection.reflected_at).toLocaleString()}
              </p>
            </div>
          ) : null}
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <XCircle className="h-3 w-3" />
          Advisory only
        </span>
        <span>Generated {new Date(analysis.created_at).toLocaleString()}</span>
        <span>{analysis.advisory_notice}</span>
      </div>
    </div>
  )
}
