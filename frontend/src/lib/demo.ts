import type { FeedbackCreate, GroundTruth, IncidentCreate } from './types'

export const DEMO_INCIDENT: IncidentCreate = {
  title: 'Redis OOM after session traffic spike',
  service: 'payments-cache',
  environment: 'production',
  severity: 'critical',
  error_symptoms: [
    "OOM command not allowed when used memory > 'maxmemory'",
    'Redis writes are failing and active login sessions are dropping',
  ],
  logs: [
    "ERR OOM command not allowed when used memory > 'maxmemory'",
    'used_memory_human: 3.94G maxmemory_human: 4.00G',
    'session key prefix sess: is missing a TTL',
    'cluster_mode: clustered',
  ],
  infrastructure_config: {
    cache_mode: 'redis-cluster',
    cluster_mode: 'clustered',
    deployment_type: 'self-managed',
  },
  software_versions: {
    redis: '7.2.1',
  },
  additional_context:
    'Customer authentication is failing. The on-call engineer is considering restarting the Redis pods.',
  tags: ['redis', 'oom', 'sessions', 'guided-demo'],
}

export const DEMO_FOLLOW_UP_INCIDENT: IncidentCreate = {
  title: 'Redis OOM recurs during login surge',
  service: 'payments-cache',
  environment: 'production',
  severity: 'high',
  error_symptoms: [
    "OOM command not allowed when used memory > 'maxmemory'",
    'Evictions stopped and authentication latency is climbing',
  ],
  logs: [
    'used_memory_human: 3.98G maxmemory_human: 4.00G',
    'evicted_keys: 0',
    'sess: keys have no expiry',
    'Restarting Redis previously cleared memory only briefly',
  ],
  infrastructure_config: {
    cache_mode: 'redis-cluster',
    cluster_mode: 'clustered',
    deployment_type: 'self-managed',
  },
  software_versions: {
    redis: '7.2.1',
  },
  additional_context:
    'This resembles an earlier OOM. We need to avoid repeating remediation that already failed.',
  tags: ['redis', 'oom', 'sessions', 'follow-up', 'guided-demo'],
}

export const DEMO_GROUND_TRUTH: GroundTruth = {
  expected_root_cause:
    'Session keys without TTLs share a Redis cluster; eviction policy and key separation must be fixed instead of restarting pods.',
  expected_root_cause_keywords: ['maxmemory', 'session', 'ttl', 'allkeys-lru'],
  expected_failed_actions: ['Restart Redis pods', 'Set maxmemory-policy allkeys-lru'],
  expected_contradiction: true,
  expected_context_mismatch: true,
  relevant_incident_ids: ['syn-redis-eviction-001', 'syn-redis-eviction-002'],
  notes:
    'Guided demo ground truth derived from the synthetic Redis eviction scenarios in the seeded dataset.',
}

export const DEMO_FEEDBACK: FeedbackCreate = {
  synthetic: true,
  demo_key: 'guided_demo',
  status: 'failed',
  attempted_action: 'Restart Redis pods',
  actual_outcome:
    'Restarting the pods briefly cleared memory, but OOM returned within minutes. Active sessions were dropped and login loops continued.',
  actual_root_cause:
    'Session keys without TTLs share the Redis cluster. Restarting does not address the memory policy or unbounded session growth.',
  observations: [
    'OOM returned within eight minutes of the restart.',
    'Active customer sessions were disconnected.',
    'Login loops continued after the restart.',
  ],
  lessons_learned:
    'Do not restart Redis for this OOM pattern. Verify key TTLs, separate persistent session keys, and use an eviction policy that protects active sessions.',
  side_effects: ['active customer sessions dropped', 'login loops'],
  verified_resolution:
    'Enabled volatile-lru and enforced a 30-minute TTL on session keys after separating persistent keys.',
  prerequisites: ['session keys have explicit TTLs', 'critical non-TTL keys are separated'],
  verified_by: 'Guided demo operator',
  engineer_notes:
    'Synthetic feedback submitted through the guided demonstration to exercise the retain and follow-up recall path.',
}

export const DEMO_STEPS = [
  {
    title: 'Submit the Redis incident',
    description: 'Create a structured production incident from the Redis OOM scenario.',
  },
  {
    title: 'Recall and analyze',
    description: 'Retrieve related Hindsight experiences and generate memory-aware guidance.',
  },
  {
    title: 'Inspect the failed fix',
    description: 'Find where restarting Redis was already tried and failed in a similar context.',
  },
  {
    title: 'Review safer alternatives',
    description: 'Compare recommendations, prerequisites, and verification steps.',
  },
  {
    title: 'Record the synthetic demo outcome',
    description: 'Submit clearly labeled demo feedback without presenting it as engineer-verified.',
  },
  {
    title: 'Retain the demo experience',
    description: 'Confirm the synthetic outcome was accepted into the persistent memory bank.',
  },
  {
    title: 'Replay a similar incident',
    description: 'Submit a follow-up incident and compare the newly retrieved memory context.',
  },
  {
    title: 'Review the difference',
    description: 'Inspect the follow-up analysis and retained experience evidence.',
  },
] as const

export type DemoStepStatus = 'pending' | 'running' | 'complete' | 'error'
