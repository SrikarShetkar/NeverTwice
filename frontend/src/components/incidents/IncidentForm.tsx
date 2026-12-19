import { FlaskConical, Sparkles } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { DEMO_INCIDENT } from '../../lib/demo'
import type { IncidentCreate, Severity } from '../../lib/types'
import {
  keyValueToLines,
  parseKeyValueLines,
  toCommaList,
  toLines,
} from '../../lib/utils'
import { Button } from '../ui/Button'
import { Field, Input, SelectInput, Textarea } from '../ui/Form'

const ENVIRONMENTS = ['production', 'staging', 'development', 'qa', 'local']
const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical']

export function IncidentForm({
  onSubmit,
  loading = false,
  submitLabel = 'Save without analysis',
  initial,
}: {
  onSubmit: (payload: IncidentCreate, options: { analyze: boolean }) => Promise<void> | void
  loading?: boolean
  submitLabel?: string
  initial?: IncidentCreate
}) {
  const source = initial ?? DEMO_INCIDENT
  const [title, setTitle] = useState(initial?.title ?? '')
  const [service, setService] = useState(initial?.service ?? '')
  const [environment, setEnvironment] = useState(initial?.environment ?? 'production')
  const [severity, setSeverity] = useState<Severity>(initial?.severity ?? 'high')
  const [symptoms, setSymptoms] = useState(initial?.error_symptoms.join('\n') ?? '')
  const [logs, setLogs] = useState(initial?.logs.join('\n') ?? '')
  const [infrastructure, setInfrastructure] = useState(
    keyValueToLines(initial?.infrastructure_config),
  )
  const [versions, setVersions] = useState(keyValueToLines(initial?.software_versions))
  const [context, setContext] = useState(initial?.additional_context ?? '')
  const [tags, setTags] = useState(initial?.tags.join(', ') ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'create' | 'analyze'>('analyze')

  const fillDemo = () => {
    setTitle(source.title)
    setService(source.service)
    setEnvironment(source.environment)
    setSeverity(source.severity)
    setSymptoms(source.error_symptoms.join('\n'))
    setLogs(source.logs.join('\n'))
    setInfrastructure(keyValueToLines(source.infrastructure_config))
    setVersions(keyValueToLines(source.software_versions))
    setContext(source.additional_context ?? '')
    setTags(source.tags.join(', '))
    setErrors({})
  }

  const submit = async (nextMode: 'create' | 'analyze') => {
    const nextErrors: Record<string, string> = {}
    if (title.trim().length < 3) nextErrors.title = 'Use at least 3 characters for the incident title.'
    if (!service.trim()) nextErrors.service = 'Service is required.'
    if (!toLines(symptoms).length) nextErrors.symptoms = 'Add at least one error symptom.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setMode(nextMode)
    const payload: IncidentCreate = {
      title: title.trim(),
      service: service.trim(),
      environment: environment.trim(),
      severity,
      error_symptoms: toLines(symptoms),
      logs: toLines(logs),
      infrastructure_config: parseKeyValueLines(infrastructure),
      software_versions: parseKeyValueLines(versions),
      additional_context: context.trim() || null,
      tags: toCommaList(tags),
    }
    await onSubmit(payload, { analyze: nextMode === 'analyze' })
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit('analyze')
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          Required fields are marked <span className="text-rose">*</span>.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon={<Sparkles className="h-3.5 w-3.5" />}
          onClick={fillDemo}
        >
          Fill Redis demo scenario
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Incident title"
          htmlFor="incident-title"
          required
          error={errors.title}
          className="sm:col-span-2"
        >
          <Input
            id="incident-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Redis OOM after session traffic spike"
            maxLength={240}
            autoComplete="off"
          />
        </Field>
        <Field label="Service" htmlFor="incident-service" required error={errors.service}>
          <Input
            id="incident-service"
            value={service}
            onChange={(event) => setService(event.target.value)}
            placeholder="payments-cache"
            maxLength={200}
            autoComplete="off"
          />
        </Field>
        <Field label="Environment" htmlFor="incident-environment" required>
          <SelectInput
            id="incident-environment"
            value={environment}
            onChange={(event) => setEnvironment(event.target.value)}
          >
            {ENVIRONMENTS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Severity" htmlFor="incident-severity" required>
          <SelectInput
            id="incident-severity"
            value={severity}
            onChange={(event) => setSeverity(event.target.value as Severity)}
            className="capitalize"
          >
            {SEVERITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectInput>
        </Field>
      </div>

      <Field
        label="Error symptoms"
        htmlFor="incident-symptoms"
        required
        error={errors.symptoms}
        hint="One per line. Quote exact error messages where possible."
      >
        <Textarea
          id="incident-symptoms"
          value={symptoms}
          onChange={(event) => setSymptoms(event.target.value)}
          rows={3}
          placeholder={"OOM command not allowed when used memory > 'maxmemory'\nWrites failing"}
        />
      </Field>

      <details className="group rounded-xl border border-line/80 bg-surface/45">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <div>
            <p className="text-sm font-medium text-ink">More context (optional)</p>
            <p className="mt-0.5 text-xs text-muted">
              Sanitized logs, infrastructure, versions, tags, and recent changes.
            </p>
          </div>
          <span className="text-xs text-muted group-open:hidden">Add details</span>
          <span className="hidden text-xs text-muted group-open:inline">Hide</span>
        </summary>
        <div className="space-y-4 border-t border-line/70 p-4">
          <Field
            label="Sanitized log excerpts"
            htmlFor="incident-logs"
            hint="One log line per block. No secrets or personal data."
          >
            <Textarea
              id="incident-logs"
              value={logs}
              onChange={(event) => setLogs(event.target.value)}
              rows={4}
              className="font-mono text-xs"
              placeholder="used_memory_human: 3.94G maxmemory_human: 4.00G"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Infrastructure configuration"
              htmlFor="incident-infra"
              hint="One key=value per line."
            >
              <Textarea
                id="incident-infra"
                value={infrastructure}
                onChange={(event) => setInfrastructure(event.target.value)}
                rows={4}
                className="font-mono text-xs"
                placeholder={'cache_mode=redis-cluster\ncluster_mode=clustered'}
              />
            </Field>
            <Field
              label="Software versions"
              htmlFor="incident-versions"
              hint="One key=value per line."
            >
              <Textarea
                id="incident-versions"
                value={versions}
                onChange={(event) => setVersions(event.target.value)}
                rows={4}
                className="font-mono text-xs"
                placeholder="redis=7.2.1"
              />
            </Field>
          </div>

          <Field
            label="Additional context"
            htmlFor="incident-context"
            hint="Operator observations, recent changes, or proposed actions."
          >
            <Textarea
              id="incident-context"
              value={context}
              onChange={(event) => setContext(event.target.value)}
              rows={3}
              placeholder="Recent rollout, traffic change, or remediation already attempted…"
            />
          </Field>

          <Field label="Tags" htmlFor="incident-tags" hint="Comma-separated, e.g. redis, oom">
            <Input
              id="incident-tags"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="redis, oom, sessions"
              autoComplete="off"
            />
          </Field>
        </div>
      </details>

      <div className="flex flex-col-reverse gap-2 border-t border-line/70 pt-4 sm:flex-row sm:items-center sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          loading={loading && mode === 'create'}
          disabled={loading}
          onClick={() => void submit('create')}
        >
          {submitLabel}
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={loading && mode === 'analyze'}
          disabled={loading}
          icon={<FlaskConical className="h-4 w-4" />}
          onClick={() => void submit('analyze')}
        >
          Create & analyze
        </Button>
      </div>
    </form>
  )
}
