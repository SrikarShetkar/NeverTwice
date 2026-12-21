import { CheckCircle2, Database, Save, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { useRecordFeedback } from '../../hooks/queries'
import type { FeedbackCreate, FeedbackResponse, FeedbackStatus } from '../../lib/types'
import { getErrorMessage, toLines } from '../../lib/utils'
import { Button } from '../ui/Button'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Alert, Badge } from '../ui/Feedback'
import { Field, Input, SelectInput, Textarea } from '../ui/Form'
import { useToast } from '../ui/toastContext'

const STATUS_OPTIONS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'successful', label: 'Successful' },
  { value: 'failed', label: 'Failed' },
  { value: 'partially_successful', label: 'Partially successful' },
  { value: 'not_attempted', label: 'Not attempted' },
]

export function FeedbackForm({
  incidentId,
  defaultAction = '',
  defaultRootCause = '',
  onSubmitted,
}: {
  incidentId: string
  defaultAction?: string
  defaultRootCause?: string
  onSubmitted?: (response: FeedbackResponse) => void
}) {
  const toast = useToast()
  const feedback = useRecordFeedback()
  const [result, setResult] = useState<FeedbackResponse | null>(null)
  const [status, setStatus] = useState<FeedbackStatus>('failed')
  const [attemptedActionOverride, setAttemptedActionOverride] = useState<string | null>(null)
  const [actualOutcome, setActualOutcome] = useState('')
  const [rootCauseOverride, setRootCauseOverride] = useState<string | null>(null)
  const [observations, setObservations] = useState('')
  const [lessons, setLessons] = useState('')
  const [sideEffects, setSideEffects] = useState('')
  const [resolution, setResolution] = useState('')
  const [prerequisites, setPrerequisites] = useState('')
  const [verifiedBy, setVerifiedBy] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const attemptedAction = attemptedActionOverride ?? defaultAction
  const actualRootCause = rootCauseOverride ?? defaultRootCause

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!attemptedAction.trim() || !actualOutcome.trim() || !actualRootCause.trim() || !lessons.trim()) {
      setError('Attempted action, actual outcome, actual root cause, and lessons learned are required.')
      return
    }
    if (!verifiedBy.trim()) {
      setError('Add the engineer or on-call handle verifying this feedback.')
      return
    }
    setError('')

    const payload: FeedbackCreate = {
      status,
      attempted_action: attemptedAction.trim(),
      actual_outcome: actualOutcome.trim(),
      actual_root_cause: actualRootCause.trim(),
      observations: toLines(observations),
      lessons_learned: lessons.trim(),
      side_effects: toLines(sideEffects),
      verified_resolution: resolution.trim() || null,
      prerequisites: toLines(prerequisites),
      verified_by: verifiedBy.trim(),
      engineer_notes: notes.trim() || null,
    }

    try {
      const response = await feedback.mutateAsync({ incidentId, payload })
      setResult(response)
      onSubmitted?.(response)
      if (response.memory_sync.status === 'synced') {
        toast.success('Feedback verified and retained', 'Hindsight accepted the experience for future recall.')
      } else {
        toast.info(
          'Feedback saved locally',
          response.memory_sync.error || 'Hindsight sync failed; the local record is preserved.',
        )
      }
    } catch (submitError) {
      toast.error('Could not record feedback', getErrorMessage(submitError))
      setError(getErrorMessage(submitError))
    }
  }

  return (
    <Card>
      <CardHeader
        title="Verified engineer feedback"
        description="Feedback is persisted locally first, then retained in Hindsight as a verified experience."
        icon={<Save className="h-4 w-4" />}
      />
      <CardContent className="space-y-4">
        {result ? (
          <Alert
            tone={result.memory_sync.status === 'synced' ? 'success' : 'warning'}
            title={
              result.memory_sync.status === 'synced'
                ? 'Feedback recorded and retained'
                : 'Feedback saved locally — Hindsight sync failed'
            }
            icon={
              result.memory_sync.status === 'synced' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <TriangleAlert className="h-4 w-4" />
              )
            }
          >
            <div className="space-y-1">
              <p>
                {result.memory_sync.status === 'synced'
                  ? 'The verified outcome is now available to future recall.'
                  : result.memory_sync.error || 'The local feedback record remains available despite sync failure.'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Badge variant={result.memory_sync.status === 'synced' ? 'success' : 'warning'} dot>
                  Memory {result.memory_sync.status}
                </Badge>
                {result.memory_sync.document_id ? (
                  <span className="font-mono text-[10px] text-muted">
                    doc {result.memory_sync.document_id}
                  </span>
                ) : null}
                {result.memory_sync.memory_operation_id ? (
                  <span className="font-mono text-[10px] text-muted">
                    op {result.memory_sync.memory_operation_id}
                  </span>
                ) : null}
              </div>
            </div>
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Attempted action" htmlFor="feedback-action" required className="sm:col-span-2">
              <Textarea
                id="feedback-action"
                value={attemptedAction}
                onChange={(event) => setAttemptedActionOverride(event.target.value)}
                rows={2}
                placeholder="Restart Redis pods"
              />
            </Field>
            <Field label="Outcome status" htmlFor="feedback-status" required>
              <SelectInput
                id="feedback-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as FeedbackStatus)}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Verified by" htmlFor="feedback-verifier" required>
              <Input
                id="feedback-verifier"
                value={verifiedBy}
                onChange={(event) => setVerifiedBy(event.target.value)}
                placeholder="on-call handle or engineer name"
                autoComplete="off"
              />
            </Field>
          </div>

          <Field label="Actual outcome" htmlFor="feedback-outcome" required>
            <Textarea
              id="feedback-outcome"
              value={actualOutcome}
              onChange={(event) => setActualOutcome(event.target.value)}
              rows={3}
              placeholder="What happened after the action was attempted?"
            />
          </Field>

          <Field label="Actual root cause" htmlFor="feedback-root-cause" required>
            <Textarea
              id="feedback-root-cause"
              value={actualRootCause}
              onChange={(event) => setRootCauseOverride(event.target.value)}
              rows={3}
              placeholder="What was confirmed as the real cause?"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Observations"
              htmlFor="feedback-observations"
              hint="One per line."
            >
              <Textarea
                id="feedback-observations"
                value={observations}
                onChange={(event) => setObservations(event.target.value)}
                rows={3}
                placeholder="OOM returned after 8 minutes"
              />
            </Field>
            <Field
              label="Side effects"
              htmlFor="feedback-side-effects"
              hint="One per line."
            >
              <Textarea
                id="feedback-side-effects"
                value={sideEffects}
                onChange={(event) => setSideEffects(event.target.value)}
                rows={3}
                placeholder="active sessions dropped"
              />
            </Field>
          </div>

          <Field label="Lessons learned" htmlFor="feedback-lessons" required>
            <Textarea
              id="feedback-lessons"
              value={lessons}
              onChange={(event) => setLessons(event.target.value)}
              rows={3}
              placeholder="What should the next responder know before acting?"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Verified resolution"
              htmlFor="feedback-resolution"
              hint="Optional if unresolved."
            >
              <Textarea
                id="feedback-resolution"
                value={resolution}
                onChange={(event) => setResolution(event.target.value)}
                rows={2}
                placeholder="What actually restored service?"
              />
            </Field>
            <Field
              label="Prerequisites"
              htmlFor="feedback-prerequisites"
              hint="One per line."
            >
              <Textarea
                id="feedback-prerequisites"
                value={prerequisites}
                onChange={(event) => setPrerequisites(event.target.value)}
                rows={2}
                placeholder="session keys have explicit TTLs"
              />
            </Field>
          </div>

          <Field label="Engineer notes" htmlFor="feedback-notes">
            <Textarea
              id="feedback-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              placeholder="Optional context for future retrieval."
            />
          </Field>

          {error ? <Alert tone="danger">{error}</Alert> : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
            <p className="flex items-center gap-1.5 text-[11px] text-muted">
              <Database className="h-3.5 w-3.5" />
              A Hindsight sync failure never discards the local feedback record.
            </p>
            <Button
              type="submit"
              variant="primary"
              loading={feedback.isPending}
              icon={<Save className="h-4 w-4" />}
            >
              Record verified feedback
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
