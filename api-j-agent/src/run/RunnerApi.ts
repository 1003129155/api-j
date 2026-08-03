import { RunRequest, RunStatus, TestRunSnapshot } from "./types";

export interface RunnerRunParams extends Omit<RunRequest, "source"> {
  source?: "ai";
}

export interface RunnerGetParams { runId: string; afterSequence?: number }
export interface RunnerCancelParams { runId: string }

export interface RunnerClientApi {
  run(params: RunnerRunParams): Promise<{ runId: string; accepted: true; status: RunStatus }>;
  get(params: RunnerGetParams): Promise<TestRunSnapshot>;
  cancel(params: RunnerCancelParams): Promise<{ accepted: boolean; status: RunStatus }>;
}
