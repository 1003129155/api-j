export type RunSource = "human" | "ai" | "ci";
export type RunStatus = "accepted" | "running" | "completed" | "cancelled" | "failed";
export type RunEventType =
  | "run_started"
  | "request_started"
  | "response_received"
  | "assertion_completed"
  | "request_completed"
  | "run_completed"
  | "run_cancelled"
  | "run_failed";

export interface RunEvent {
  protocolVersion: 1;
  runId: string;
  sequence: number;
  timestamp: string;
  source: RunSource;
  type: RunEventType;
  payload: unknown;
}

export interface RunTarget {
  type: "request" | "directory" | "collection";
  path?: string;
}

export interface RunRequest {
  collectionPath: string;
  target?: RunTarget;
  environmentId?: string;
  timeoutMs?: number;
  source: RunSource;
}

export interface RequestReport {
  relativeFile: string;
  name: string;
  method: string;
  url: string;
  status?: number;
  durationMs: number;
  passed: boolean;
  assertions: Array<{ expression: string; operator: string; passed: boolean; message?: string }>;
  error?: string;
}

export interface RunReport {
  protocolVersion: 1;
  runId: string;
  source: RunSource;
  status: RunStatus;
  startedAt: string;
  completedAt?: string;
  stats: RunStats;
  requests: RequestReport[];
  error?: string;
}

export interface RunStats {
  total: number;
  completed: number;
  passed: number;
  failed: number;
  assertionsPassed: number;
  assertionsFailed: number;
}

export interface TestRunSnapshot {
  runId: string;
  status: RunStatus;
  events: RunEvent[];
  stats: RunStats;
  reportPath?: string;
  error?: string;
}
