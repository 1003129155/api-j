export type DraftAssertion =
  | { kind: "status"; status: number; description?: string }
  | { kind: "schema"; schema: Record<string, unknown>; description?: string }
  | { kind: "required"; paths: string[]; description?: string }
  | { kind: "boundary"; path: string; operator: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "between"; value: unknown; description?: string }
  | { kind: "auth-failure"; statuses: number[]; description?: string };

export interface DraftKeyValue {
  name: string;
  value: string;
  disabled?: boolean;
}

export interface DraftRequest {
  name: string;
  method: string;
  url: string;
  headers?: DraftKeyValue[];
  params?: Array<DraftKeyValue & { type: "path" | "query" }>;
  body?: { mode: "json" | "text"; value: unknown };
  assertions: DraftAssertion[];
}

export interface TestDraft {
  schemaVersion: 1;
  draftId: string;
  status: "staged" | "ready";
  locale: SupportedLocale;
  source: {
    kind: "ai";
    analysisId?: string;
    operationId?: string;
  };
  generatedAt: string;
  request: DraftRequest;
  publishedAt?: string;
  publishedFile?: string;
}

export interface CreateTestDraftInput {
  source?: {
    analysisId?: string;
    operationId?: string;
  };
  request: DraftRequest;
}
import { SupportedLocale } from "../i18n/Locale";
