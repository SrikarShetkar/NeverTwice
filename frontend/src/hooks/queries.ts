import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../lib/api'
import type {
  AnalysisRequest,
  EvaluationCompareRequest,
  FeedbackCreate,
  IncidentCreate,
  MemoryRecallRequest,
  MemoryReflectRequest,
} from '../lib/types'

export const queryKeys = {
  health: ['health'] as const,
  incidents: (limit = 50, offset = 0) => ['incidents', limit, offset] as const,
  incident: (id: string) => ['incident', id] as const,
  memoryHistory: (limit = 50, offset = 0) => ['memory-history', limit, offset] as const,
  evaluations: (limit = 20, offset = 0) => ['evaluations', limit, offset] as const,
}

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.health(signal),
    refetchInterval: 30_000,
    retry: 1,
    staleTime: 10_000,
  })
}

export function useIncidents(limit = 100, offset = 0) {
  return useQuery({
    queryKey: queryKeys.incidents(limit, offset),
    queryFn: ({ signal }) => api.listIncidents({ limit, offset }, signal),
  })
}

export function useIncident(incidentId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.incident(incidentId ?? ''),
    queryFn: ({ signal }) => api.getIncident(incidentId as string, signal),
    enabled: Boolean(incidentId),
    retry: 1,
  })
}

export function useMemoryHistory(limit = 100, offset = 0) {
  return useQuery({
    queryKey: queryKeys.memoryHistory(limit, offset),
    queryFn: ({ signal }) => api.memoryHistory({ limit, offset }, signal),
  })
}

export function useEvaluations(limit = 20, offset = 0) {
  return useQuery({
    queryKey: queryKeys.evaluations(limit, offset),
    queryFn: ({ signal }) => api.listEvaluations({ limit, offset }, signal),
  })
}

export function useCreateIncident() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: IncidentCreate) => api.createIncident(payload),
    onSuccess: (incident) => {
      queryClient.setQueryData(queryKeys.incident(incident.id), {
        incident,
        analyses: [],
        feedback: [],
        remediation_attempts: [],
      })
      queryClient.invalidateQueries({ queryKey: ['incidents'] })
    },
  })
}

export function useAnalyzeIncident() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      incidentId,
      payload,
    }: {
      incidentId: string
      payload: AnalysisRequest
    }) => api.analyzeIncident(incidentId, payload),
    onSuccess: (analysis) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.incident(analysis.incident_id) })
      queryClient.invalidateQueries({ queryKey: ['incidents'] })
      queryClient.invalidateQueries({ queryKey: ['memory-history'] })
    },
  })
}

export function useRecordFeedback() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      incidentId,
      payload,
    }: {
      incidentId: string
      payload: FeedbackCreate
    }) => api.recordFeedback(incidentId, payload),
    onSuccess: (_response, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.incident(variables.incidentId) })
      queryClient.invalidateQueries({ queryKey: ['incidents'] })
      queryClient.invalidateQueries({ queryKey: ['memory-history'] })
    },
  })
}

export function useRiskCheck() {
  return useMutation({
    mutationFn: ({
      incidentId,
      proposedActions,
    }: {
      incidentId: string
      proposedActions: string[]
    }) => api.riskCheck(incidentId, proposedActions),
  })
}

export function useMemoryRecall() {
  return useMutation({
    mutationFn: (payload: MemoryRecallRequest) => api.recallMemory(payload),
  })
}

export function useMemoryReflect() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: MemoryReflectRequest) => api.reflectMemory(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['memory-history'] })
    },
  })
}

export function useCompareEvaluation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: EvaluationCompareRequest) => api.compareEvaluation(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['evaluations'] })
      queryClient.invalidateQueries({ queryKey: ['incidents'] })
      queryClient.invalidateQueries({ queryKey: ['memory-history'] })
    },
  })
}
