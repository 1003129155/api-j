import { Diagnostic, SourceLocation } from "../analyzer/types";
import { SupportedLocale } from "../i18n/Locale";

export interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  description?: string;
  parameters?: Array<{
    name: string;
    in: "path" | "query" | "header" | "cookie";
    required?: boolean;
    description?: string;
    schema?: unknown;
  }>;
  requestBody?: any;
  responses?: Record<string, unknown>;
  "x-source-key"?: string;
  "x-source-location"?: SourceLocation;
}

export interface OpenApiDocumentInput {
  openapi: string;
  info?: { title?: string; version?: string };
  paths: Record<string, Record<string, OpenApiOperation>>;
  components?: { schemas?: Record<string, unknown> };
}

export interface OpenCollectionRequestModel {
  info: Record<string, unknown>;
  http: Record<string, unknown>;
  runtime?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  extensions: {
    "api-j": {
      sourceKey: string;
      operationId: string;
      status: "active" | "orphaned";
      sourceLocation?: SourceLocation;
    };
  };
}

export interface SyncState {
  schemaVersion: 1;
  analyzerVersion: string;
  workspaceFormatVersion: "1.0.0";
  entries: Record<string, {
    operationId: string;
    relativeFile: string;
    sourceHash: string;
    generatedSnapshot: OpenCollectionRequestModel;
    generatedFileHash: string;
    status: "active" | "orphaned";
  }>;
}

export interface SyncChange {
  sourceKey: string;
  operationId: string;
  relativeFile: string;
  summary: string;
}

export interface SyncConflict extends SyncChange {
  fields: string[];
}

export type SyncConflictDecision = "local" | "generated";

export interface SyncConflictCandidate {
  sourceKey: string;
  operationId: string;
  absolutePath: string;
  relativeFile: string;
  currentContent: string;
  localModel: OpenCollectionRequestModel;
  generatedModel: OpenCollectionRequestModel;
}

export interface PlannedWrite {
  absolutePath: string;
  relativePath: string;
  content: string;
  expectedCurrentHash: string | null;
}

export interface SyncPlan {
  planId: string;
  projectRoot: string;
  collectionPath: string;
  locale: SupportedLocale;
  created: SyncChange[];
  updated: SyncChange[];
  unchanged: SyncChange[];
  orphaned: SyncChange[];
  conflicts: SyncConflict[];
  diagnostics: Diagnostic[];
  inputHashes: {
    openApi: string;
    workspace: string;
    state: string;
  };
  writes: PlannedWrite[];
  nextState: SyncState;
  conflictCandidates: Record<string, SyncConflictCandidate>;
}

export interface SyncInput {
  projectRoot: string;
  collectionPath: string;
  openApi: OpenApiDocumentInput;
  locale?: SupportedLocale;
  baseUrl?: string;
}

export interface ApplyResult {
  planId: string;
  writtenFiles: string[];
  backupPath?: string;
  statePath: string;
}
