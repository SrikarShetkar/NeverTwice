import type {
  AccessSessionStatus,
  AnalysisRequest,
  AnalysisResponse,
  ErrorResponse,
  EvaluationCompareRequest,
  EvaluationListResponse,
  EvaluationResult,
  FeedbackCreate,
  FeedbackResponse,
  HealthResponse,
  IncidentCreate,
  IncidentDetail,
  IncidentListResponse,
  IncidentRecord,
  MemoryHistoryResponse,
  MemoryRecallRequest,
  MemoryRecallResponse,
  MemoryReflectRequest,
  MemoryReflectResponse,
  RiskCheckResponse,
} from './types'

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? 'http://localhost:8000' : '')
).replace(/\/+$/, '')

const DEFAULT_TIMEOUT_MS = 20_000

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly details: unknown
  readonly retryable: boolean

  constructor(
    message: string,
    options: {
      code?: string
      status?: number
      details?: unknown
      retryable?: boolean
    } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = options.code ?? 'UNKNOWN_ERROR'
    this.status = options.status ?? 0
    this.details = options.details
    this.retryable = options.retryable ?? false
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  timeoutMs?: number
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)

  const onAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onAbort)

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'include',
      signal: controller.signal,
    })

    const raw = await response.text()
    let payload: unknown = null
    if (raw) {
      try {
        payload = JSON.parse(raw)
      } catch {
        payload = raw
      }
    }

    if (!response.ok) {
      const errorPayload = payload as Partial<ErrorResponse> | null
      const error = errorPayload?.error
      throw new ApiError(error?.message || `Request failed with status ${response.status}.`, {
        code: error?.code || `HTTP_${response.status}`,
        status: response.status,
        details: error?.details ?? payload,
        retryable: error?.retryable ?? response.status >= 500,
      })
    }

    return payload as T
  } catch (error) {
    if (error instanceof ApiError) {
      throw error
    }
    if (controller.signal.aborted && !options.signal?.aborted) {
      throw new ApiError(
        `The request did not finish within ${Math.round(timeoutMs / 1000)} seconds.`,
        { code: 'REQUEST_TIMEOUT', retryable: true },
      )
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('The request was cancelled.', { code: 'REQUEST_CANCELLED' })
    }
    throw new ApiError(
      'The NeverTwice API could not be reached. Confirm the backend is running and CORS is configured.',
      { code: 'NETWORK_ERROR', retryable: true, details: error },
    )
  } finally {
    window.clearTimeout(timeout)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

function queryString(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  }
  const result = search.toString()
  return result ? `?${result}` : ''
}

export const api = {
  health: (signal?: AbortSignal) => request<HealthResponse>('/health', { signal }),

  accessSession: (signal?: AbortSignal) =>
    request<AccessSessionStatus>('/api/auth/session', { signal }),

  createAccessSession: (password: string) =>
    request<AccessSessionStatus>('/api/auth/session', {
      method: 'POST',
      body: { password },
    }),

  listIncidents: (params: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
    request<IncidentListResponse>(`/api/incidents${queryString(params)}`, { signal }),

  createIncident: (payload: IncidentCreate, signal?: AbortSignal) =>
    request<IncidentRecord>('/api/incidents', {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 30_000,
    }),

  getIncident: (incidentId: string, signal?: AbortSignal) =>
    request<IncidentDetail>(`/api/incidents/${encodeURIComponent(incidentId)}`, { signal }),

  analyzeIncident: (incidentId: string, payload: AnalysisRequest, signal?: AbortSignal) =>
    request<AnalysisResponse>(`/api/incidents/${encodeURIComponent(incidentId)}/analyze`, {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 150_000,
    }),

  recordFeedback: (incidentId: string, payload: FeedbackCreate, signal?: AbortSignal) =>
    request<FeedbackResponse>(`/api/incidents/${encodeURIComponent(incidentId)}/feedback`, {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 75_000,
    }),

  riskCheck: (incidentId: string, proposedActions: string[], signal?: AbortSignal) =>
    request<RiskCheckResponse>(`/api/incidents/${encodeURIComponent(incidentId)}/risk-check`, {
      method: 'POST',
      body: { proposed_actions: proposedActions },
      signal,
      timeoutMs: 75_000,
    }),

  recallMemory: (payload: MemoryRecallRequest, signal?: AbortSignal) =>
    request<MemoryRecallResponse>('/api/memory/recall', {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 60_000,
    }),

  reflectMemory: (payload: MemoryReflectRequest, signal?: AbortSignal) =>
    request<MemoryReflectResponse>('/api/memory/reflect', {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 120_000,
    }),

  memoryHistory: (
    params: {
      limit?: number
      offset?: number
      operation?: string
      incident_id?: string
    } = {},
    signal?: AbortSignal,
  ) => request<MemoryHistoryResponse>(`/api/memory/history${queryString(params)}`, { signal }),

  compareEvaluation: (payload: EvaluationCompareRequest, signal?: AbortSignal) =>
    request<EvaluationResult>('/api/evaluation/compare', {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 240_000,
    }),

  listEvaluations: (params: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
    request<EvaluationListResponse>(`/api/evaluation/results${queryString(params)}`, { signal }),
}
