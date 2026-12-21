import {
  Activity,
  Database,
  History,
  Layers,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { PageHeader } from '../components/layout/PageHeader'
import { StatCard } from '../components/domain/StatCard'
import { ExperienceCard } from '../components/domain/ExperienceCard'
import { StatusBadge } from '../components/domain/Indicators'
import { Button } from '../components/ui/Button'
import { buttonVariants } from '../components/ui/buttonVariants'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Alert, Badge, EmptyState, Skeleton } from '../components/ui/Feedback'
import { Field, Input } from '../components/ui/Form'
import { Select } from '../components/ui/Overlays'
import { useMemoryHistory, useMemoryRecall } from '../hooks/queries'
import type { MemoryBudget, RetrievedExperience } from '../lib/types'
import {
  cn,
  formatDate,
  formatPercent,
  formatRelative,
  getErrorMessage,
  getOutcomeTone,
  titleCase,
  truncate,
} from '../lib/utils'

const INITIAL_QUERY = 'historical incident failed remediation side effects operational lessons'
const EMPTY_EXPERIENCES: RetrievedExperience[] = []
const BUDGET_OPTIONS = [
  { value: 'low', label: 'Low budget' },
  { value: 'mid', label: 'Mid budget' },
  { value: 'high', label: 'High budget' },
]

function experienceKey(retrieved: RetrievedExperience, index: number): string {
  return `${retrieved.experience.incident_id}-${retrieved.document_id ?? retrieved.memory_fact_ids[0] ?? index}`
}

function matchesText(retrieved: RetrievedExperience, needle: string): boolean {
  if (!needle) return true
  const { experience } = retrieved
  const haystack = [
    experience.incident_id,
    experience.service,
    experience.environment,
    experience.root_cause,
    experience.verified_resolution,
    experience.lessons_learned,
    ...experience.error_symptoms,
    ...experience.side_effects,
    ...experience.prerequisites,
    ...experience.attempted_remediation.flatMap((attempt) => [
      attempt.action,
      attempt.notes,
      ...attempt.side_effects,
    ]),
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(needle)
}

export default function MemoryVault() {
  const recall = useMemoryRecall()
  const history = useMemoryHistory(100)
  const didLoad = useRef(false)
  const [query, setQuery] = useState(INITIAL_QUERY)
  const [service, setService] = useState('')
  const [budget, setBudget] = useState<MemoryBudget>('high')
  const [textFilter, setTextFilter] = useState('')
  const [environment, setEnvironment] = useState('all')
  const [outcome, setOutcome] = useState('all')
  const [provenance, setProvenance] = useState('all')
  const [selectedKey, setSelectedKey] = useState('')
  const [formError, setFormError] = useState('')

  const runSearch = (next?: { query?: string; service?: string; budget?: MemoryBudget }) => {
    const searchQuery = (next?.query ?? query).trim()
    const searchService = (next?.service ?? service).trim()
    const searchBudget = next?.budget ?? budget
    if (!searchQuery && !searchService) {
      setFormError('Enter a query or a service name to search Hindsight.')
      return
    }
    setFormError('')
    setSelectedKey('')
    recall.mutate({
      query: searchQuery || null,
      service: searchService || null,
      budget: searchBudget,
      max_tokens: 16000,
      types: ['world', 'experience'],
    })
  }

  useEffect(() => {
    if (didLoad.current) return
    didLoad.current = true
    runSearch({ query: INITIAL_QUERY, service: '', budget: 'high' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const experiences = recall.data?.experiences ?? EMPTY_EXPERIENCES
  const rawMemories = recall.data?.results ?? []
  const operations = history.data?.items ?? []

  const environmentOptions = useMemo(() => {
    const values = Array.from(new Set(experiences.map((item) => item.experience.environment))).sort()
    return [
      { value: 'all', label: 'All environments' },
      ...values.map((value) => ({ value, label: value })),
    ]
  }, [experiences])

  const outcomeOptions = useMemo(() => {
    const values = Array.from(
      new Set(experiences.map((item) => item.experience.remediation_outcome).filter(Boolean)),
    ).sort()
    return [
      { value: 'all', label: 'All outcomes' },
      ...values.map((value) => ({ value, label: titleCase(value) })),
    ]
  }, [experiences])

  const filteredExperiences = useMemo(() => {
    const needle = textFilter.trim().toLowerCase()
    return experiences.filter((item) => {
      const experience = item.experience
      if (environment !== 'all' && experience.environment !== environment) return false
      if (outcome !== 'all' && experience.remediation_outcome !== outcome) return false
      if (provenance === 'engineer_feedback' && experience.source !== 'engineer_feedback') return false
      if (provenance === 'synthetic_seed' && experience.source !== 'synthetic_seed') return false
      if (provenance === 'verified' && !experience.verified) return false
      if (provenance === 'unverified' && experience.verified) return false
      return matchesText(item, needle)
    })
  }, [environment, experiences, outcome, provenance, textFilter])

  const selectedEntry = useMemo(() => {
    const found = filteredExperiences.find(
      (item, index) => experienceKey(item, index) === selectedKey,
    )
    if (found) return { retrieved: found, index: filteredExperiences.indexOf(found) }
    if (!filteredExperiences.length) return null
    return { retrieved: filteredExperiences[0], index: 0 }
  }, [filteredExperiences, selectedKey])

  const failedActionCount = useMemo(
    () =>
      experiences.reduce(
        (count, item) =>
          count +
          item.experience.attempted_remediation.filter((attempt) => attempt.outcome === 'failed').length,
        0,
      ),
    [experiences],
  )
  const serviceCount = new Set(experiences.map((item) => item.experience.service)).size
  const successfulOps = operations.filter((item) => item.status === 'success').length
  const syncRate = operations.length ? successfulOps / operations.length : null
  const filtersActive =
    Boolean(textFilter.trim()) || environment !== 'all' || outcome !== 'all' || provenance !== 'all'

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    runSearch()
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Institutional memory"
        title="Memory Vault"
        description="Search the retained experience bank, inspect prior remediation outcomes and side effects, and verify how engineer feedback reaches Hindsight."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              icon={<RefreshCw className="h-4 w-4" />}
              loading={recall.isPending}
              onClick={() => runSearch()}
            >
              Refresh recall
            </Button>
            <Link to="/demo" className={buttonVariants({ variant: 'primary', size: 'md' })}>
              <PlayCircle className="h-4 w-4" />
              Guided demo
            </Link>
          </>
        }
      />

      <Card>
        <CardHeader
          title="Search recalled experiences"
          description="Uses Hindsight semantic recall. Structured experiences are extracted from returned memory facts."
          icon={<Search className="h-4 w-4" />}
          action={
            recall.data ? (
              <Badge variant="accent" dot>
                Bank {recall.data.bank_id}
              </Badge>
            ) : undefined
          }
        />
        <CardContent className="p-4">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_210px_160px_auto] lg:items-end">
              <Field label="Semantic query" htmlFor="vault-query" error={formError}>
                <Input
                  id="vault-query"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Redis OOM restart failed sessions TTL"
                  autoComplete="off"
                />
              </Field>
              <Field label="Service filter" htmlFor="vault-service" hint="Optional backend filter">
                <Input
                  id="vault-service"
                  value={service}
                  onChange={(event) => setService(event.target.value)}
                  placeholder="payments-cache"
                  autoComplete="off"
                />
              </Field>
              <Field label="Recall budget" htmlFor="vault-budget">
                <Select
                  ariaLabel="Recall budget"
                  value={budget}
                  onValueChange={(value) => setBudget(value as MemoryBudget)}
                  options={BUDGET_OPTIONS}
                />
              </Field>
              <Button
                type="submit"
                variant="primary"
                loading={recall.isPending}
                icon={<Search className="h-4 w-4" />}
                className="h-10"
              >
                Recall memory
              </Button>
            </div>
          </form>
          {recall.data ? (
            <p className="mt-3 text-[11px] text-muted">
              Recalled at {formatDate(recall.data.retrieved_at)} · {rawMemories.length} memory fragment
              {rawMemories.length === 1 ? '' : 's'} · {experiences.length} structured experience
              {experiences.length === 1 ? '' : 's'}
              {recall.data.operation_id ? ` · operation ${recall.data.operation_id}` : ''}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {recall.isError ? (
        <Alert tone="danger" title="Memory recall failed">
          {getErrorMessage(recall.error)} Check that Hindsight is configured or mock mode is explicitly
          enabled.
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Experiences recalled"
          value={experiences.length}
          hint={`${rawMemories.length} raw memory fragments`}
          icon={Database}
          tone="accent"
          loading={recall.isPending}
        />
        <StatCard
          label="Services represented"
          value={serviceCount}
          hint="Across structured experiences in this recall"
          icon={Layers}
          tone="cyan"
          loading={recall.isPending}
        />
        <StatCard
          label="Failed actions found"
          value={failedActionCount}
          hint="Remediation attempts recorded as failed"
          icon={ShieldAlert}
          tone="rose"
          loading={recall.isPending}
        />
        <StatCard
          label="Memory operation success"
          value={syncRate === null ? '—' : formatPercent(syncRate)}
          hint={`${operations.length} tracked operation${operations.length === 1 ? '' : 's'}`}
          icon={Activity}
          tone={syncRate !== null && syncRate < 1 ? 'amber' : 'emerald'}
          loading={history.isPending}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.35fr)]">
        <Card className="flex max-h-[520px] min-h-0 flex-col overflow-hidden xl:h-[760px] xl:max-h-none">
          <CardHeader
            title="Stored experiences"
            description={`${filteredExperiences.length} of ${experiences.length} recalled experience${experiences.length === 1 ? '' : 's'} shown.`}
            icon={<Database className="h-4 w-4" />}
            action={
              filtersActive ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => {
                    setTextFilter('')
                    setEnvironment('all')
                    setOutcome('all')
                    setProvenance('all')
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
          <div className="shrink-0 space-y-2.5 border-b border-line/70 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <Input
                aria-label="Filter recalled experiences"
                value={textFilter}
                onChange={(event) => setTextFilter(event.target.value)}
                placeholder="Filter IDs, causes, actions, side effects…"
                className="h-9 pl-8 text-xs"
                autoComplete="off"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select
                ariaLabel="Filter by environment"
                value={environment}
                onValueChange={setEnvironment}
                options={environmentOptions}
                className="h-9 text-xs"
              />
              <Select
                ariaLabel="Filter by remediation outcome"
                value={outcome}
                onValueChange={setOutcome}
                options={outcomeOptions}
                className="h-9 text-xs"
              />
            </div>
            <Select
              ariaLabel="Filter by provenance"
              value={provenance}
              onValueChange={setProvenance}
              options={[
                { value: 'all', label: 'All provenance' },
                { value: 'engineer_feedback', label: 'Engineer feedback' },
                { value: 'synthetic_seed', label: 'Synthetic seed' },
                { value: 'verified', label: 'Verified (synthetic or engineer)' },
                { value: 'unverified', label: 'Unverified' },
              ]}
              className="h-9 text-xs"
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {recall.isPending ? (
              <div className="space-y-2 p-1">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Skeleton key={index} className="h-[84px] w-full rounded-xl" />
                ))}
              </div>
            ) : filteredExperiences.length === 0 ? (
              <div className="p-2">
                <EmptyState
                  icon={Search}
                  title="No matching experiences"
                  description={
                    experiences.length
                      ? 'No recalled experience matches these filters. Widen the environment, outcome, provenance, or text filter.'
                      : 'Hindsight recall returned no structured experiences for this query. Try broader terms or another service.'
                  }
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setTextFilter('')
                        setEnvironment('all')
                        setOutcome('all')
                        setProvenance('all')
                        if (!experiences.length) {
                          runSearch({
                            query: 'historical incident remediation lesson failure',
                            service: '',
                            budget: 'high',
                          })
                        }
                      }}
                    >
                      Broaden recall
                    </Button>
                  }
                  className="border-0 bg-transparent py-6"
                />
              </div>
            ) : (
              <div className="space-y-1.5" role="listbox" aria-label="Recalled experiences">
                {filteredExperiences.map((retrieved, index) => {
                  const { experience } = retrieved
                  const key = experienceKey(retrieved, index)
                  const active = selectedEntry?.index === index
                  const failedCount = experience.attempted_remediation.filter(
                    (attempt) => attempt.outcome === 'failed',
                  ).length
                  return (
                    <button
                      key={key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => setSelectedKey(key)}
                      className={cn(
                        'w-full rounded-xl border px-3 py-2.5 text-left transition-colors',
                        active
                          ? 'border-accent/50 bg-accent/[0.08]'
                          : 'border-line/70 bg-surface/35 hover:border-line-strong hover:bg-panel-raised/50',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'truncate font-mono text-[11px]',
                            active ? 'text-accent-bright' : 'text-subtle',
                          )}
                        >
                          {experience.incident_id}
                        </span>
                        <Badge
                          variant={experience.synthetic ? 'accent' : 'info'}
                          className="shrink-0 px-2 py-0 text-[10px]"
                        >
                          {experience.synthetic ? 'Synthetic' : 'Engineer'}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink">
                        {truncate(experience.root_cause, 110)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted">
                        <span className="font-mono">{experience.service}</span>
                        <span>· {experience.environment}</span>
                        <span className={cn('font-medium', getOutcomeTone(experience.remediation_outcome))}>
                          · {titleCase(experience.remediation_outcome)}
                        </span>
                        {failedCount ? <span className="text-rose">· {failedCount} failed</span> : null}
                        {retrieved.relevance_score !== null ? (
                          <span>· {formatPercent(retrieved.relevance_score)} match</span>
                        ) : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </Card>

        <Card className="flex min-h-0 flex-col overflow-hidden xl:h-[760px]">
          <CardHeader
            title="Selected experience"
            description={
              selectedEntry
                ? `${selectedEntry.retrieved.experience.service} · ${selectedEntry.retrieved.experience.environment} · inspect evidence, outcomes, prerequisites, and provenance.`
                : 'Select an experience to inspect its retained evidence.'
            }
            icon={<Database className="h-4 w-4" />}
            action={
              selectedEntry ? (
                <Badge variant={selectedEntry.retrieved.experience.verified ? 'success' : 'warning'}>
                  {selectedEntry.retrieved.experience.verified
                    ? selectedEntry.retrieved.experience.synthetic
                      ? 'Synthetic verification'
                      : 'Engineer verified'
                    : 'Unverified'}
                </Badge>
              ) : undefined
            }
          />
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {recall.isPending ? (
              <div className="space-y-4">
                <Skeleton className="h-10 w-2/3" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : selectedEntry ? (
              <ExperienceCard
                key={experienceKey(selectedEntry.retrieved, selectedEntry.index)}
                retrieved={selectedEntry.retrieved}
                className="border-line/80 bg-surface/35 shadow-none"
              />
            ) : (
              <EmptyState
                icon={Database}
                title="No experience selected"
                description="Run a recall or widen your filters to inspect retained experiences."
                className="border-0 bg-transparent py-12"
              />
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Memory operations"
            description="Recent retain, recall, and reflection activity with status and latency."
            icon={<History className="h-4 w-4" />}
            action={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh memory operations"
                onClick={() => history.refetch()}
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', history.isFetching && 'animate-spin')}
                />
              </Button>
            }
          />
          <CardContent className="p-4">
            {history.isPending ? (
              <div className="space-y-2.5">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : history.isError ? (
              <Alert tone="warning" title="History unavailable">
                {getErrorMessage(history.error)}
              </Alert>
            ) : operations.length === 0 ? (
              <EmptyState
                icon={History}
                title="No memory activity yet"
                description="Recall and retain operations will appear here as you analyze incidents and record feedback."
                className="border-0 bg-transparent py-6"
              />
            ) : (
              <div className="space-y-2">
                {operations.slice(0, 8).map((operation) => (
                  <div
                    key={operation.id}
                    className="rounded-lg border border-line/70 bg-surface/40 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        {titleCase(operation.operation)}
                        <span className="ml-1.5 font-mono text-[10px] font-normal text-muted">
                          {operation.incident_id ?? 'no incident'}
                        </span>
                      </span>
                      <StatusBadge status={operation.status} />
                    </div>
                    <p className="mt-1 truncate text-[10px] text-muted">
                      {operation.bank_id} · {operation.latency_ms} ms ·{' '}
                      {formatRelative(operation.created_at)}
                      {operation.external_id ? ` · ${operation.external_id}` : ''}
                    </p>
                    {operation.error ? (
                      <p className="mt-1 line-clamp-2 text-[10px] text-rose">{operation.error}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Raw Hindsight memory fragments"
            description="Unstructured recall facts before structured experience extraction."
            icon={<Search className="h-4 w-4" />}
            action={<Badge variant="muted">{rawMemories.length} fragments</Badge>}
          />
          <CardContent className="p-4">
            {rawMemories.length ? (
              <details className="group">
                <summary className="cursor-pointer text-xs font-medium text-subtle">
                  Inspect {rawMemories.length} raw fragment{rawMemories.length === 1 ? '' : 's'}
                </summary>
                <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                  {rawMemories.slice(0, 6).map((memory) => (
                    <div
                      key={memory.id}
                      className="rounded-lg border border-line/70 bg-surface/40 px-3 py-2.5"
                    >
                      <p className="text-xs leading-relaxed text-subtle">{memory.text}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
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
                  {rawMemories.length > 6 ? (
                    <p className="text-[11px] text-muted">
                      Showing 6 of {rawMemories.length} fragments returned by Hindsight.
                    </p>
                  ) : null}
                </div>
              </details>
            ) : (
              <p className="text-xs text-muted">
                {recall.isPending
                  ? 'Recalling memory fragments…'
                  : 'No raw memory fragments returned for this query.'}
              </p>
            )}
            <ul className="mt-4 space-y-1.5 border-t border-line/70 pt-3 text-[11px] leading-relaxed text-muted">
              <li>• Synthetic seeds are curated and verified by dataset maintainers.</li>
              <li>• Engineer feedback is persisted locally first, then retained in Hindsight.</li>
              <li>• Reflections are inferred lessons, not verified facts.</li>
              <li>• Missing historical citations trigger provenance warnings in analysis.</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
