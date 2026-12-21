import { ArrowRight, RefreshCw, Search, Siren } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { PageHeader } from '../components/layout/PageHeader'
import { SeverityBadge, StatusBadge } from '../components/domain/Indicators'
import { IncidentForm } from '../components/incidents/IncidentForm'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Alert, EmptyState, Skeleton } from '../components/ui/Feedback'
import { Input } from '../components/ui/Form'
import { Select } from '../components/ui/Overlays'
import { useToast } from '../components/ui/toastContext'
import { useAnalyzeIncident, useCreateIncident, useIncidents } from '../hooks/queries'
import type { IncidentCreate, IncidentStatus } from '../lib/types'
import { formatRelative, getErrorMessage } from '../lib/utils'

export default function IncidentWorkspace() {
  const navigate = useNavigate()
  const toast = useToast()
  const incidents = useIncidents(100)
  const createIncident = useCreateIncident()
  const analyzeIncident = useAnalyzeIncident()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | IncidentStatus>('all')

  useEffect(() => {
    if (window.location.hash !== '#new-incident') return
    const timer = window.setTimeout(() => {
      document.getElementById('new-incident')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [])

  const filtered = useMemo(() => {
    const items = incidents.data?.items ?? []
    const needle = query.trim().toLowerCase()
    return items.filter((incident) => {
      if (status !== 'all' && incident.status !== status) return false
      if (!needle) return true
      return (
        incident.title.toLowerCase().includes(needle) ||
        incident.service.toLowerCase().includes(needle) ||
        incident.id.toLowerCase().includes(needle) ||
        incident.error_symptoms.some((symptom) => symptom.toLowerCase().includes(needle))
      )
    })
  }, [incidents.data, query, status])

  const handleCreate = async (payload: IncidentCreate, options: { analyze: boolean }) => {
    let incidentId: string
    try {
      const incident = await createIncident.mutateAsync(payload)
      incidentId = incident.id
      toast.success('Incident created', `${incident.title} was stored locally.`)
    } catch (error) {
      toast.error('Could not create incident', getErrorMessage(error))
      return
    }

    if (options.analyze) {
      try {
        await analyzeIncident.mutateAsync({
          incidentId,
          payload: { include_reflection: true, reflect_budget: 'mid' },
        })
        toast.success('Memory-aware analysis ready', 'Hindsight recall and risk checks completed.')
      } catch (error) {
        toast.error('Incident created, but analysis failed', getErrorMessage(error))
      }
    }
    navigate(`/incidents/${incidentId}`)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incident Workspace"
        description="Capture the incident essentials first. Add logs, infrastructure, and versions when they are available."
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.75fr)]">
        <Card id="new-incident" className="scroll-mt-24">
          <CardHeader
            title="New incident"
            description="Analysis recalls institutional memory before it recommends a path."
            icon={<Siren className="h-4 w-4" />}
          />
          <CardContent>
            <IncidentForm
              onSubmit={handleCreate}
              loading={createIncident.isPending || analyzeIncident.isPending}
            />
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader
            title="Incident queue"
            description="Stored incidents ordered by most recently created."
            icon={<Search className="h-4 w-4" />}
            action={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh incident queue"
                onClick={() => incidents.refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            }
          />
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px] xl:grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_150px]">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, service, ID, symptom…"
                aria-label="Search incidents"
              />
              <Select
                ariaLabel="Filter by status"
                value={status}
                onValueChange={(value) => setStatus(value as 'all' | IncidentStatus)}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'new', label: 'New' },
                  { value: 'analyzed', label: 'Analyzed' },
                  { value: 'feedback_recorded', label: 'Feedback recorded' },
                ]}
              />
            </div>

            {incidents.isPending ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : incidents.isError ? (
              <Alert tone="danger" title="Could not load incidents">
                {getErrorMessage(incidents.error)}
              </Alert>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={Siren}
                title={incidents.data?.items.length ? 'No matching incidents' : 'Queue is empty'}
                description={
                  incidents.data?.items.length
                    ? 'Adjust the search or status filter.'
                    : 'Create the first incident with the structured intake form.'
                }
                className="py-8"
              />
            ) : (
              <div className="max-h-[720px] space-y-2.5 overflow-y-auto pr-1">
                {filtered.map((incident) => (
                  <Link
                    key={incident.id}
                    to={`/incidents/${incident.id}`}
                    className="group block rounded-xl border border-line/80 bg-surface/45 p-3.5 transition-all hover:border-accent/35 hover:bg-panel-raised/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-2 text-sm font-medium leading-snug text-ink group-hover:text-accent-bright">
                        {incident.title}
                      </p>
                      <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-bright" />
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-[11px] text-muted">
                      {incident.error_symptoms[0] ?? 'No symptom summary'}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={incident.severity} />
                      <StatusBadge status={incident.status} />
                      <span className="ml-auto font-mono text-[10px] text-muted">
                        {incident.service} · {formatRelative(incident.created_at)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
