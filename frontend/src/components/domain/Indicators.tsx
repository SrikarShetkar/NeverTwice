import { Bot, Database, Eye, ShieldAlert } from 'lucide-react'

import type { EvidenceSource, RiskLevel, Severity } from '../../lib/types'
import {
  cn,
  getEvidenceTone,
  getRiskTone,
  getSeverityTone,
  getStatusTone,
  titleCase,
} from '../../lib/utils'
import { Badge } from '../ui/Feedback'

export function SeverityBadge({
  severity,
  className,
}: {
  severity: Severity | string
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize',
        getSeverityTone(severity),
        className,
      )}
    >
      {severity}
    </span>
  )
}

export function RiskBadge({
  level,
  score,
  className,
}: {
  level: RiskLevel | string
  score?: number
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide',
        getRiskTone(level),
        className,
      )}
    >
      <ShieldAlert className="h-3 w-3" />
      {level}
      {score !== undefined ? <span className="font-normal opacity-80">· {score}</span> : null}
    </span>
  )
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="default" dot className={cn(getStatusTone(status), className)}>
      {titleCase(status)}
    </Badge>
  )
}

export function EvidenceSourceBadge({ source }: { source: EvidenceSource | string }) {
  const Icon = source === 'historical_evidence' ? Database : source === 'current_observation' ? Eye : Bot
  const label =
    source === 'historical_evidence'
      ? 'Historical evidence'
      : source === 'current_observation'
        ? 'Current observation'
        : 'AI inference'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-medium tracking-wide uppercase',
        getEvidenceTone(source),
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
  )
}

export function ConfidenceBar({
  confidence,
  className,
}: {
  confidence: number
  className?: string
}) {
  const pct = Math.round(Math.min(1, Math.max(0, confidence)) * 100)
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent to-cyan"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="tabular text-[11px] font-medium text-subtle">{pct}% confidence</span>
    </div>
  )
}

export function ProvenancePill({ synthetic, verified }: { synthetic: boolean; verified: boolean }) {
  const verificationLabel = verified
    ? synthetic
      ? 'Synthetic verification'
      : 'Engineer verified'
    : 'Unverified'
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={verified ? 'success' : 'warning'}>{verificationLabel}</Badge>
      <Badge variant={synthetic ? 'accent' : 'info'}>
        {synthetic ? 'Synthetic seed' : 'Engineer feedback'}
      </Badge>
    </div>
  )
}
