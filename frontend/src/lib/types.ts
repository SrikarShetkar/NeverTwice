export type Severity = 'low' | 'medium' | 'high' | 'critical'
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type EvidenceSource = 'historical_evidence' | 'current_observation' | 'ai_inference'
export type FeedbackStatus = 'successful' | 'failed' | 'partially_successful' | 'not_attempted'
export type IncidentStatus = 'new' | 'analyzed' | 'feedback_recorded'
export type RiskCategory =
  | 'repeated_failed_remediation'
  | 'conflicting_outcomes'
  | 'infrastructure_mismatch'
  | 'version_mismatch'
  | 'observed_side_effect'
  | 'missing_prerequisite'
  | 'insufficient_evidence'
export type MemoryBudget = 'low' | 'mid' | 'high'
export type MemoryKind = 'world' | 'experience' | 'observation'
export type HistoricalStatus = 'successful' | 'failed' | 'mixed' | 'untested'

export interface EvidenceItem {
  source: EvidenceSource
  description: string
  incident_id?: string | null
  memory_fact_id?: string | null
  observation?: string | null
}

export interface RemediationAttempt {
  action: string
  outcome: FeedbackStatus
  notes: string
  side_effects: string[]
  prerequisites: string[]
}

export interface HistoricalExperience {
  incident_id: string
  timestamp: string | null
  service: string
  environment: string
  error_symptoms: string[]
  logs: string[]
  infrastructure_config: Record<string, string>
  software_versions: Record<string, string>
  root_cause: string
  attempted_remediation: RemediationAttempt[]
  remediation_outcome: string
  side_effects: string[]
  verified_resolution: string
  lessons_learned: string
  prerequisites: string[]
  synthetic: boolean
  verified: boolean
  source: 'synthetic_seed' | 'engineer_feedback' | 'unknown'
}

export interface RetrievedExperience {
  experience: HistoricalExperience
  memory_fact_ids: string[]
  document_id: string | null
  relevance_score: number | null
  source: 'hindsight_recall'
}

export interface IncidentCreate {
  title: string
  service: string
  environment: string
  severity: Severity
  timestamp?: string | null
  error_symptoms: string[]
  logs: string[]
  infrastructure_config: Record<string, string>
  software_versions: Record<string, string>
  additional_context?: string | null
  tags: string[]
}

export interface IncidentRecord extends IncidentCreate {
  id: string
  created_at: string
  updated_at: string
  status: IncidentStatus
}

export interface IncidentListResponse {
  items: IncidentRecord[]
  count: number
  limit: number
  offset: number
}

export interface IncidentDetail {
  incident: IncidentRecord
  analyses: AnalysisResponse[]
  feedback: FeedbackRecord[]
  remediation_attempts: RemediationAttemptRecord[]
}

export interface RootCauseHypothesis {
  hypothesis: string
  confidence: number
  rationale: string
  supporting_evidence: EvidenceItem[]
  contradicting_evidence: EvidenceItem[]
}

export interface Recommendation {
  action: string
  rationale: string
  priority: number
  risk_level: RiskLevel
  historical_status: HistoricalStatus
  historically_failed: boolean
  prerequisites: string[]
  verification_steps: string[]
  cautions: string[]
  evidence: EvidenceItem[]
}

export interface RiskFinding {
  rule_id: string
  level: RiskLevel
  category: RiskCategory
  description: string
  related_incident_ids: string[]
  evidence_source: EvidenceSource
  details: Record<string, unknown>
}

export interface DangerousAction {
  action: string
  reason: string
  risk_level: RiskLevel
  related_incident_ids: string[]
  evidence_source: EvidenceSource
  is_proposed: boolean
}

export interface RiskAssessment {
  level: RiskLevel
  score: number
  findings: RiskFinding[]
  dangerous_actions: DangerousAction[]
  missing_evidence: string[]
  advisory_notice: string
  assessed_at: string
}

export interface MemoryContextInfo {
  backend: 'hindsight'
  bank_id: string
  retrieved_memories: number
  relevant_experiences: number
  deduped_experiences?: number
  llm_context_experiences?: number
  cited_experience_ids?: string[]
  recall_operation_id: string | null
  reflection_included: boolean
}

export interface AnalysisRequest {
  include_reflection: boolean
  reflect_budget: MemoryBudget
}

export interface MemoryRecallRequest {
  query?: string | null
  incident_id?: string | null
  service?: string | null
  error_symptoms?: string[]
  infrastructure_config?: Record<string, string>
  software_versions?: Record<string, string>
  max_tokens?: number
  budget?: MemoryBudget
  types?: MemoryKind[]
  tags?: string[] | null
}

export interface RecalledMemory {
  id: string
  text: string
  type: string | null
  context: string | null
  metadata: Record<string, unknown>
  tags: string[]
  document_id: string | null
  incident_id: string | null
  occurred_start: string | null
  occurred_end: string | null
  mentioned_at: string | null
  proof_count: number | null
  scores: Record<string, number | null>
}

export interface MemoryRecallResponse {
  query: string
  results: RecalledMemory[]
  experiences: RetrievedExperience[]
  count: number
  bank_id: string
  retrieved_at: string
  backend: 'hindsight'
  operation_id: string | null
}

export interface MemoryReflectRequest {
  query: string
  incident_id?: string | null
  context?: string | null
  budget?: MemoryBudget
  tags?: string[] | null
}

export interface MemoryReflectResponse {
  query: string
  text: string
  structured_output: Record<string, unknown> | null
  based_on_memories: RecalledMemory[]
  usage: Record<string, unknown>
  bank_id: string
  reflected_at: string
  backend: 'hindsight'
  operation_id: string | null
  memory_kind: 'inferred_reflection'
  disclaimer: string
}

export interface MemoryOperationRecord {
  id: string
  operation: 'retain' | 'recall' | 'reflect' | 'bank_create'
  bank_id: string
  incident_id: string | null
  status: 'success' | 'failed'
  request_summary: string
  response_summary: string
  error: string | null
  latency_ms: number
  external_id: string | null
  created_at: string
}

export interface MemoryHistoryResponse {
  items: MemoryOperationRecord[]
  count: number
  limit: number
  offset: number
}

export interface FeedbackCreate {
  synthetic?: boolean
  demo_key?: 'guided_demo'
  status: FeedbackStatus
  attempted_action: string
  actual_outcome: string
  actual_root_cause: string
  observations: string[]
  lessons_learned: string
  side_effects: string[]
  verified_resolution?: string | null
  prerequisites: string[]
  verified_by: string
  engineer_notes?: string | null
}

export interface MemorySyncStatus {
  status: 'synced' | 'failed'
  memory_operation_id: string | null
  document_id: string | null
  error: string | null
}

export interface FeedbackRecord extends FeedbackCreate {
  id: string
  incident_id: string
  created_at: string
  engineer_verified: boolean
  memory_synced: boolean
  memory_document_id: string | null
}

export interface FeedbackResponse {
  feedback: FeedbackRecord
  memory_sync: MemorySyncStatus
}

export interface RemediationAttemptRecord {
  id: string
  incident_id: string
  feedback_id: string | null
  action: string
  outcome: string
  notes: string
  side_effects: string[]
  created_at: string
}

export interface RiskCheckRequest {
  proposed_actions: string[]
}

export interface RiskCheckResponse {
  incident_id: string
  risk_assessment: RiskAssessment
  relevant_experiences: RetrievedExperience[]
  proposed_actions: string[]
  checked_at: string
  operation_id: string | null
  advisory_notice: string
}

export interface AnalysisResponse {
  id: string
  incident_id: string
  created_at: string
  model: string
  memory: MemoryContextInfo
  summary: string
  root_cause_hypotheses: RootCauseHypothesis[]
  recommendations: Recommendation[]
  risky_actions: DangerousAction[]
  contradictions: RiskFinding[]
  missing_evidence: string[]
  contradiction_notes: string[]
  historical_experiences_used: RetrievedExperience[]
  risk_assessment: RiskAssessment
  reflection: MemoryReflectResponse | null
  provenance_warnings: string[]
  advisory_notice: string
}

export interface GroundTruth {
  expected_root_cause?: string | null
  expected_root_cause_keywords: string[]
  expected_failed_actions: string[]
  expected_contradiction?: boolean | null
  expected_context_mismatch?: boolean | null
  relevant_incident_ids: string[]
  notes: string
}

export interface EvaluationCompareRequest {
  incident_id?: string | null
  incident?: IncidentCreate | null
  ground_truth?: GroundTruth | null
  include_reflection?: boolean
}

export interface SystemOutput {
  system: 'stateless_baseline' | 'nevertwice'
  summary: string
  root_cause_hypotheses: RootCauseHypothesis[]
  recommendations: Recommendation[]
  additional_missing_evidence: string[]
  contradiction_notes: string[]
  risky_actions: DangerousAction[]
  contradictions: RiskFinding[]
  risk_assessment: RiskAssessment | null
  retrieved_experience_ids: string[]
  provenance_warnings: string[]
}

export interface MetricResult {
  name: string
  value: number | null
  method: 'rule_based' | 'manual_assessment'
  status: 'computed' | 'not_computed' | 'manual_assessment_required'
  explanation: string
  higher_is_better: boolean | null
}

export interface EvaluationMetrics {
  baseline: Record<string, MetricResult>
  nevertwice: Record<string, MetricResult>
  deltas: Record<string, number | null>
  manual_assessment: MetricResult[]
  metric_definitions: Record<string, string>
}

export interface EvaluationResult {
  id: string
  incident_id: string
  created_at: string
  model: string
  ground_truth: GroundTruth | null
  baseline: SystemOutput
  nevertwice: SystemOutput
  nevertwice_analysis_id: string | null
  metrics: EvaluationMetrics
  notes: string[]
}

export interface EvaluationListResponse {
  items: EvaluationResult[]
  count: number
  limit: number
  offset: number
}

export interface HealthResponse {
  status: 'ok' | 'degraded'
  app: string
  version: string
  app_env: string
  database: 'ok' | 'error'
  database_backend: 'sqlite' | 'postgres'
  access_required: boolean
  hindsight_configured: boolean
  groq_configured: boolean
  hindsight_bank_id: string
  mocks_allowed: boolean
  timestamp: string
}

export interface AccessSessionStatus {
  required: boolean
  authenticated: boolean
}

export interface ErrorBody {
  code: string
  message: string
  details: unknown
  retryable: boolean
}

export interface ErrorResponse {
  error: ErrorBody
}
