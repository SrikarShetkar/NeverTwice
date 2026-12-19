import { AlertTriangle, Ban, CheckCircle2, Database, ListChecks, ShieldAlert, Sparkles } from 'lucide-react'

import type { SystemOutput } from '../../lib/types'
import { cn } from '../../lib/utils'
import { Badge, EmptyState } from '../ui/Feedback'
import { EvidenceSourceBadge, RiskBadge } from '../domain/Indicators'

export function SystemOutputPanel({
  output,
  className,
}: {
  output: SystemOutput
  className?: string
}) {
  const risk = output.risk_assessment
  const topHypothesis = [...output.root_cause_hypotheses].sort(
    (a, b) => b.confidence - a.confidence,
  )[0]
  const failedRecommendations = output.recommendations.filter(
    (recommendation) =>
      recommendation.historically_failed || recommendation.historical_status === 'failed',
  )

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={output.system === 'nevertwice' ? 'accent' : 'muted'}>
          {output.system === 'nevertwice' ? <Sparkles className="h-3 w-3" /> : null}
          {output.system === 'nevertwice' ? 'NeverTwice · memory-aware' : 'Stateless baseline · no memory'}
        </Badge>
        {risk ? <RiskBadge level={risk.level} score={risk.score} /> : <Badge variant="muted">No risk assessment</Badge>}
        <Badge variant="muted">
          {output.retrieved_experience_ids.length} experience{output.retrieved_experience_ids.length === 1 ? '' : 's'} cited
        </Badge>
        {failedRecommendations.length ? (
          <Badge variant="danger">
            <AlertTriangle className="h-3 w-3" />
            Marks a historically failed action
          </Badge>
        ) : (
          <Badge variant="muted">No recommendation marked historically failed</Badge>
        )}
      </div>

      <div>
        <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">Summary</p>
        <p className="mt-1.5 text-sm leading-relaxed text-subtle">{output.summary}</p>
      </div>

      {topHypothesis ? (
        <div className="rounded-xl border border-line/80 bg-surface/45 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-sm font-medium text-ink">{topHypothesis.hypothesis}</p>
            <Badge variant="accent">{Math.round(topHypothesis.confidence * 100)}% confidence</Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">{topHypothesis.rationale}</p>
        </div>
      ) : (
        <p className="text-xs text-muted">No root-cause hypothesis returned.</p>
      )}

      {output.contradictions.length || output.contradiction_notes.length ? (
        <div className="rounded-xl border border-amber/20 bg-amber/[0.035] p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber">
            <AlertTriangle className="h-3.5 w-3.5" />
            Contradictions detected
          </p>
          <ul className="mt-2 space-y-1.5">
            {output.contradictions.map((finding, index) => (
              <li key={`${finding.rule_id}-${index}`} className="text-xs leading-relaxed text-subtle">
                {finding.description}
              </li>
            ))}
            {output.contradiction_notes.map((note) => (
              <li key={note} className="text-xs leading-relaxed text-subtle">
                {note}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {output.risky_actions.length ? (
        <div className="rounded-xl border border-rose/20 bg-rose/[0.035] p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-rose">
            <Ban className="h-3.5 w-3.5" />
            Risky actions surfaced
          </p>
          <div className="mt-2 space-y-2">
            {output.risky_actions.map((action, index) => (
              <div key={`${action.action}-${index}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-medium text-ink">{action.action}</p>
                  <RiskBadge level={action.risk_level} />
                  {action.is_proposed ? <Badge variant="danger">Proposed</Badge> : null}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-subtle">{action.reason}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
          <ShieldAlert className="h-3 w-3" />
          Recommendations · {output.recommendations.length}
        </p>
        {output.recommendations.length ? (
          <div className="space-y-2">
            {output.recommendations.map((recommendation, index) => (
              <div
                key={`${recommendation.action}-${index}`}
                className={cn(
                  'rounded-xl border p-3.5',
                  recommendation.historically_failed
                    ? 'border-rose/25 bg-rose/[0.03]'
                    : 'border-line/80 bg-surface/45',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-medium text-ink">{recommendation.action}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recommendation.historically_failed ? (
                      <Badge variant="danger">Historically failed</Badge>
                    ) : (
                      <Badge
                        variant={
                          recommendation.historical_status === 'successful'
                            ? 'success'
                            : recommendation.historical_status === 'mixed'
                              ? 'warning'
                              : 'muted'
                        }
                      >
                        History: {recommendation.historical_status}
                      </Badge>
                    )}
                    <RiskBadge level={recommendation.risk_level} />
                  </div>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-subtle">{recommendation.rationale}</p>
                {recommendation.prerequisites.length ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-cyan">
                      <ListChecks className="h-3 w-3" />
                      Prerequisites
                    </span>
                    {recommendation.prerequisites.map((item) => (
                      <Badge key={item} variant="info">
                        {item}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {recommendation.verification_steps.length ? (
                  <div className="mt-2">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] text-muted uppercase">
                      <CheckCircle2 className="h-3 w-3 text-emerald" />
                      Verification steps
                    </p>
                    <ul className="mt-1 space-y-1">
                      {recommendation.verification_steps.map((step) => (
                        <li key={step} className="text-[11px] leading-relaxed text-subtle">
                          � {step}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {recommendation.cautions.length ? (
                  <div className="mt-2 rounded-lg border border-amber/20 bg-amber/[0.04] px-2.5 py-2">
                    <p className="text-[10px] font-semibold tracking-[0.12em] text-amber uppercase">
                      Cautions
                    </p>
                    <ul className="mt-1 space-y-1">
                      {recommendation.cautions.map((caution) => (
                        <li key={caution} className="text-[11px] leading-relaxed text-subtle">
                          � {caution}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {recommendation.evidence.length ? (
                  <div className="mt-2 border-t border-line/70 pt-2">
                    <p className="text-[10px] font-semibold tracking-[0.12em] text-muted uppercase">
                      Evidence � {recommendation.evidence.length}
                    </p>
                    <ul className="mt-1.5 space-y-1.5">
                      {recommendation.evidence.map((item, evidenceIndex) => (
                        <li
                          key={`${item.source}-${item.incident_id ?? evidenceIndex}`}
                          className="text-[11px] leading-relaxed text-subtle"
                        >
                          <EvidenceSourceBadge source={item.source} />
                          <span className="ml-1.5">{item.description}</span>
                          {item.incident_id ? (
                            <span className="ml-1.5 font-mono text-[10px] text-accent-bright">
                              [{item.incident_id}]
                            </span>
                          ) : null}
                          {item.memory_fact_id ? (
                            <span className="ml-1.5 font-mono text-[10px] text-muted">
                              {item.memory_fact_id}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={ShieldAlert}
            title="No recommendations"
            description="This output did not include any remediation recommendations."
            className="py-6"
          />
        )}
      </div>

      {output.additional_missing_evidence.length ? (
        <div>
          <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
            Missing evidence
          </p>
          <ul className="space-y-1.5">
            {output.additional_missing_evidence.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs leading-relaxed text-subtle">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {output.retrieved_experience_ids.length ? (
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
            <Database className="h-3 w-3" />
            Retrieved experience IDs
          </p>
          <p className="font-mono text-[11px] leading-relaxed text-accent-bright">
            {output.retrieved_experience_ids.join(' · ')}
          </p>
        </div>
      ) : null}

      {output.provenance_warnings.length ? (
        <div>
          <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-amber uppercase">
            Provenance warnings
          </p>
          <ul className="space-y-1.5">
            {output.provenance_warnings.map((warning) => (
              <li key={warning} className="text-xs leading-relaxed text-amber">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
