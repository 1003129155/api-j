import { SupportedLocale } from "../i18n/Locale";

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  file?: string;
  line?: number;
  character?: number;
}

export interface SourceLocation {
  file: string;
  line: number;
  character: number;
}

export interface ApiParameterModel {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required: boolean;
  description?: string;
  schema: unknown;
}

export interface ApiOperationModel {
  sourceKey: string;
  operationId: string;
  controllerClass: string;
  javaMethod: string;
  httpMethod: string;
  path: string;
  summary?: string;
  parameters: ApiParameterModel[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
  sourceLocation: SourceLocation;
}

export interface ApiProjectModel {
  rootPath: string;
  operations: ApiOperationModel[];
  schemas: Record<string, unknown>;
}

export interface AnalysisStats {
  scannedFileCount: number;
  controllerCount: number;
  operationCount: number;
  schemaCount: number;
}

export interface AnalysisResult {
  project: ApiProjectModel;
  diagnostics: Diagnostic[];
  stats: AnalysisStats;
}

export interface AnalyzerOptions {
  locale?: SupportedLocale;
  modules?: string[];
  packageNames?: string[];
  controllers?: string[];
  sourceFiles?: string[];
  excludeDirectories?: string[];
}
