import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

import { ApiError } from './api'
import type { RiskLevel, Severity } from './types'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(value: string | null | undefined, withTime = true): string {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date)
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000)
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
    ['second', 1],
  ]
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds || unit === 'second') {
      return formatter.format(Math.round(diffSeconds / seconds), unit)
    }
  }
  return 'just now'
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

export function truncate(value: string, length = 140): string {
  if (value.length <= length) return value
  return `${value.slice(0, length).trimEnd()}…`
}

export function toLines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export function toCommaList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function parseKeyValueLines(value: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of toLines(value)) {
    const separator = line.indexOf('=')
    if (separator === -1) {
      result[line] = ''
      continue
    }
    const key = line.slice(0, separator).trim()
    if (key) result[key] = line.slice(separator + 1).trim()
  }
  return result
}

export function keyValueToLines(value: Record<string, string> | undefined): string {
  if (!value) return ''
  return Object.entries(value)
    .map(([key, item]) => `${key}=${item}`)
    .join('\n')
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'An unexpected error occurred.'
}

export function getErrorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.code : undefined
}

export function isRetryable(error: unknown): boolean {
  return error instanceof ApiError ? error.retryable : false
}

export function getSeverityTone(severity: Severity | string): string {
  switch (severity) {
    case 'critical':
      return 'border-rose/30 bg-rose/10 text-rose'
    case 'high':
      return 'border-amber/30 bg-amber/10 text-amber'
    case 'medium':
      return 'border-cyan/25 bg-cyan/10 text-cyan'
    case 'low':
      return 'border-emerald/25 bg-emerald/10 text-emerald'
    default:
      return 'border-line-strong bg-panel-raised text-subtle'
  }
}

export function getRiskTone(level: RiskLevel | string): string {
  switch (level) {
    case 'CRITICAL':
      return 'border-rose/35 bg-rose/10 text-rose'
    case 'HIGH':
      return 'border-amber/35 bg-amber/10 text-amber'
    case 'MEDIUM':
      return 'border-cyan/30 bg-cyan/10 text-cyan'
    case 'LOW':
      return 'border-emerald/30 bg-emerald/10 text-emerald'
    default:
      return 'border-line-strong bg-panel-raised text-subtle'
  }
}

export function getRiskColor(level: RiskLevel | string): string {
  switch (level) {
    case 'CRITICAL':
      return '#fb7185'
    case 'HIGH':
      return '#fbbf24'
    case 'MEDIUM':
      return '#22d3ee'
    case 'LOW':
      return '#34d399'
    default:
      return '#7e8ca6'
  }
}

export function getStatusTone(status: string): string {
  switch (status) {
    case 'analyzed':
      return 'border-accent/30 bg-accent/10 text-accent-bright'
    case 'feedback_recorded':
      return 'border-emerald/30 bg-emerald/10 text-emerald'
    case 'new':
      return 'border-cyan/25 bg-cyan/10 text-cyan'
    case 'synced':
    case 'successful':
    case 'success':
      return 'border-emerald/30 bg-emerald/10 text-emerald'
    case 'failed':
      return 'border-rose/30 bg-rose/10 text-rose'
    case 'partially_successful':
      return 'border-amber/30 bg-amber/10 text-amber'
    case 'not_attempted':
    case 'not_computed':
      return 'border-line-strong bg-panel-raised text-muted'
    default:
      return 'border-line-strong bg-panel-raised text-subtle'
  }
}

export function getOutcomeTone(outcome: string): string {
  switch (outcome.toLowerCase()) {
    case 'successful':
    case 'resolved':
      return 'text-emerald'
    case 'failed':
      return 'text-rose'
    case 'partially_successful':
      return 'text-amber'
    default:
      return 'text-muted'
  }
}

export function getEvidenceTone(source: string): string {
  switch (source) {
    case 'historical_evidence':
      return 'border-accent/30 bg-accent/10 text-accent-bright'
    case 'current_observation':
      return 'border-cyan/30 bg-cyan/10 text-cyan'
    default:
      return 'border-line-strong bg-panel-raised text-muted'
  }
}

export function safeStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function safeStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }
}

export function safeStorageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore unavailable storage.
  }
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}
