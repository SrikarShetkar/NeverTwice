import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Database,
  FileText,
  ListChecks,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useState } from 'react'

import type { RetrievedExperience } from '../../lib/types'
import { cn, formatPercent, getOutcomeTone, titleCase } from '../../lib/utils'
import { Card } from '../ui/Card'
import { Badge } from '../ui/Feedback'
import { ProvenancePill } from './Indicators'

export function ExperienceCard({
  retrieved,
  compact = false,
  className,
}: {
  retrieved: RetrievedExperience
  compact?: boolean
  className?: string
}) {
  const { experience, relevance_score: relevanceScore, memory_fact_ids: memoryFactIds } = retrieved
  const [expanded, setExpanded] = useState(!compact)
  const failedAttempts = experience.attempted_remediation.filter((item) => item.outcome === 'failed')

  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-accent-bright">
              <Database className="h-3.5 w-3.5" />
              {experience.incident_id}
            </span>
            <Badge variant="muted">{experience.environment}</Badge>
            <Badge variant="muted">{experience.service}</Badge>
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>Remediation outcome:</span>
            <span className={cn('font-medium', getOutcomeTone(experience.remediation_outcome))}>
              {titleCase(experience.remediation_outcome)}
            </span>
            {relevanceScore !== null ? (
              <>
                <span className="text-line-strong">/</span>
                <span className="text-subtle">{formatPercent(relevanceScore)} relevance</span>
              </>
            ) : null}
          </p>
        </div>
        <ProvenancePill synthetic={experience.synthetic} verified={experience.verified} />
      </div>

      <div className="space-y-4 px-4 py-4">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.16em] text-muted uppercase">
            Root cause
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{experience.root_cause}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-rose/15 bg-rose/[0.035] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-rose">
              <X className="h-3.5 w-3.5" />
              Failed approaches
            </p>
            {failedAttempts.length ? (
              <ul className="mt-2 space-y-1.5">
                {failedAttempts.map((attempt, index) => (
                  <li key={`${attempt.action}-${index}`} className="text-xs leading-relaxed text-subtle">
                    {attempt.action}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted">No failed remediation recorded.</p>
            )}
          </div>
          <div className="rounded-xl border border-emerald/15 bg-emerald/[0.035] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald">
              <Check className="h-3.5 w-3.5" />
              Verified path
            </p>
            <p className="mt-2 text-xs leading-relaxed text-subtle">
              {experience.verified_resolution || 'No verified resolution recorded.'}
            </p>
          </div>
        </div>

        {experience.lessons_learned ? (
          <div className="rounded-xl border border-accent/15 bg-accent/[0.045] px-3 py-2.5">
            <p className="text-[10px] font-semibold tracking-[0.14em] text-accent-bright uppercase">
              Lesson learned
            </p>
            <p className="mt-1 text-xs leading-relaxed text-subtle">{experience.lessons_learned}</p>
          </div>
        ) : null}

        {experience.side_effects.length || experience.prerequisites.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {experience.side_effects.length ? (
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Observed side effects
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {experience.side_effects.map((effect) => (
                    <Badge key={effect} variant="warning">
                      {effect}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
            {experience.prerequisites.length ? (
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-cyan">
                  <ListChecks className="h-3.5 w-3.5" />
                  Prerequisites
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {experience.prerequisites.map((item) => (
                    <Badge key={item} variant="info">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-ink"
          aria-expanded={expanded}
        >
          <ChevronDown
            className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-180')}
          />
          {expanded ? 'Hide full experience' : 'Inspect full experience'}
        </button>

        <AnimatePresence initial={false}>
          {expanded ? (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <div className="space-y-4 border-t border-line/70 pt-4">
                {experience.error_symptoms.length ? (
                  <div>
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      Error symptoms
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {experience.error_symptoms.map((symptom) => (
                        <Badge key={symptom} variant="muted">
                          {symptom}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      <FileText className="h-3 w-3" />
                      Infrastructure
                    </p>
                    <dl className="mt-2 space-y-1.5">
                      {Object.entries(experience.infrastructure_config).map(([key, value]) => (
                        <div key={key} className="flex items-start justify-between gap-3 text-xs">
                          <dt className="font-mono text-muted">{key}</dt>
                          <dd className="text-right text-subtle">{value || '—'}</dd>
                        </div>
                      ))}
                      {!Object.keys(experience.infrastructure_config).length ? (
                        <p className="text-xs text-muted">No infrastructure details.</p>
                      ) : null}
                    </dl>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      <ShieldAlert className="h-3 w-3" />
                      Software versions
                    </p>
                    <dl className="mt-2 space-y-1.5">
                      {Object.entries(experience.software_versions).map(([key, value]) => (
                        <div key={key} className="flex items-start justify-between gap-3 text-xs">
                          <dt className="font-mono text-muted">{key}</dt>
                          <dd className="text-right text-subtle">{value || '—'}</dd>
                        </div>
                      ))}
                      {!Object.keys(experience.software_versions).length ? (
                        <p className="text-xs text-muted">No version details.</p>
                      ) : null}
                    </dl>
                  </div>
                </div>

                {experience.attempted_remediation.length ? (
                  <div>
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      Remediation history
                    </p>
                    <div className="mt-2 space-y-2">
                      {experience.attempted_remediation.map((attempt, index) => (
                        <div
                          key={`${attempt.action}-detail-${index}`}
                          className="rounded-lg border border-line/80 bg-surface/50 px-3 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-ink">{attempt.action}</p>
                            <span
                              className={cn(
                                'text-[11px] font-medium capitalize',
                                getOutcomeTone(attempt.outcome),
                              )}
                            >
                              {titleCase(attempt.outcome)}
                            </span>
                          </div>
                          {attempt.notes ? (
                            <p className="mt-1 text-xs leading-relaxed text-muted">{attempt.notes}</p>
                          ) : null}
                          {attempt.side_effects.length ? (
                            <p className="mt-1.5 text-[11px] text-amber">
                              Side effects: {attempt.side_effects.join(', ')}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {experience.logs.length ? (
                  <div>
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                      Sanitized log excerpts
                    </p>
                    <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-line/80 bg-canvas/70 p-3 font-mono text-[11px] leading-relaxed text-subtle">
                      {experience.logs.join('\n')}
                    </pre>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>
                    {memoryFactIds.length
                      ? `${memoryFactIds.length} linked memory fact${memoryFactIds.length === 1 ? '' : 's'}`
                      : 'No linked memory fact IDs'}
                  </span>
                  <span>Timestamp: {experience.timestamp ? new Date(experience.timestamp).toLocaleDateString() : 'Unknown'}</span>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </Card>
  )
}
