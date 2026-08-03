import { createHash } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { generateOpenApiDocument } from "../analyzer/OpenApiDocumentGenerator";
import { SpringAnalyzer } from "../analyzer/SpringAnalyzer";
import { DiagnosticSeverity } from "../analyzer/types";
import { TestDraftStore } from "../draft/TestDraftStore";
import { applyApiWorkspaceSync, planApiWorkspaceSync, resolveApiWorkspaceSyncPlan } from "../sync/ApiWorkspaceSync";
import { OpenApiDocumentInput, SyncPlan } from "../sync/types";
import { RunnerClientApi } from "../run/RunnerApi";
import { LocalApiRunner } from "../run/LocalApiRunner";
import { AuthorizedRoots, defaultApiJHome, defaultAuthorizedRootsPath } from "./AuthorizedRoots";
import { parseLocale, SupportedLocale } from "../i18n/Locale";
import { readProjectLocale } from "../workspace/ProjectLayout";
import { createContractDraftInput } from "../draft/ContractDraftFactory";
import { TestRunSnapshot } from "../run/types";
import { publishTest } from "../draft/TestPublisher";

const DRAFT_KEY_VALUE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "value"],
  properties: {
    name: { type: "string", minLength: 1 },
    value: { type: "string" },
    disabled: { type: "boolean" },
  },
} as const;

const DRAFT_ASSERTION_SCHEMA = {
  oneOf: [
    {
      type: "object", additionalProperties: false, required: ["kind", "status"],
      properties: { kind: { const: "status" }, status: { type: "integer", minimum: 100, maximum: 599 }, description: { type: "string" } },
    },
    {
      type: "object", additionalProperties: false, required: ["kind", "schema"],
      properties: { kind: { const: "schema" }, schema: { type: "object", minProperties: 1 }, description: { type: "string" } },
    },
    {
      type: "object", additionalProperties: false, required: ["kind", "paths"],
      properties: { kind: { const: "required" }, paths: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", minLength: 1 } }, description: { type: "string" } },
    },
    {
      type: "object", additionalProperties: false, required: ["kind", "path", "operator", "value"],
      properties: {
        kind: { const: "boundary" }, path: { type: "string", minLength: 1 },
        operator: { type: "string", enum: ["eq", "neq", "gt", "gte", "lt", "lte", "between"] },
        value: {}, description: { type: "string" },
      },
    },
    {
      type: "object", additionalProperties: false, required: ["kind", "statuses"],
      properties: { kind: { const: "auth-failure" }, statuses: { type: "array", minItems: 1, uniqueItems: true, items: { type: "integer", enum: [401, 403] } }, description: { type: "string" } },
    },
  ],
} as const;

export const MCP_TOOLS = [
  {
    name: "analyze_spring_project",
    title: "Analyze Spring project",
    description: "Analyze Spring MVC controllers in an authorized local project and generate a local OpenAPI resource.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["projectPath"],
      properties: {
        projectPath: { type: "string", description: "Absolute path to an IDE-authorized Spring project." },
        locale: { type: "string", enum: ["zh-CN", "en-US", "ja-JP"], description: "Language for generated names and AI draft descriptions." },
        filters: {
          type: "object",
          additionalProperties: false,
          properties: {
            modules: { type: "array", items: { type: "string" } },
            packages: { type: "array", items: { type: "string" } },
            controllers: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "plan_api_workspace_sync",
    title: "Plan API workspace sync",
    description: "Build a read-only preview for synchronizing an analyzed API into an OpenCollection workspace.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["collectionPath"],
      properties: {
        analysisId: { type: "string", description: "Existing analysis id from analyze_spring_project. Mutually exclusive with projectPath." },
        projectPath: { type: "string", description: "Analyze this authorized project and plan in one call. Mutually exclusive with analysisId." },
        locale: { type: "string", enum: ["zh-CN", "en-US", "ja-JP"] },
        collectionPath: { type: "string", description: "Absolute collection path inside the analyzed project." },
        baseUrl: { type: "string" },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "apply_api_workspace_sync",
    title: "Apply API workspace sync",
    description: "Apply a previously reviewed sync plan and optionally generate runnable contract tests locally.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["planId"],
      properties: {
        planId: { type: "string" },
        includeFiles: { type: "boolean", description: "Return every written file path; false by default." },
        conflictDecisions: { type: "object", additionalProperties: { type: "string", enum: ["local", "generated"] } },
        contractDrafts: {
          type: "array",
          description: "Create runnable local contract tests after applying the sync.",
          items: {
            type: "object", additionalProperties: false, required: ["operationId"],
            properties: {
              operationId: { type: "string" },
              name: { type: "string" },
              parameterValues: { type: "object", additionalProperties: { type: "string" } },
            },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "create_api_test",
    title: "Create API test",
    description: "Create and publish a runnable API test from an analyzed operation, or from custom test content.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["collectionPath"],
      properties: {
        collectionPath: { type: "string", description: "Absolute OpenCollection path inside an IDE-authorized workspace." },
        analysisId: { type: "string", description: "Analysis containing operationId for local contract generation. Mutually exclusive with test." },
        operationId: { type: "string", description: "Operation to generate locally. Mutually exclusive with test." },
        preset: { type: "string", enum: ["contract"], default: "contract" },
        name: { type: "string" },
        parameterValues: { type: "object", additionalProperties: { type: "string" } },
        test: {
          type: "object", additionalProperties: false, required: ["request"],
          description: "Custom test content. Mutually exclusive with analysisId/operationId.",
          properties: {
            source: {
              type: "object", additionalProperties: false,
              properties: { analysisId: { type: "string", minLength: 1 }, operationId: { type: "string", minLength: 1 } },
            },
            request: {
              type: "object", additionalProperties: false, required: ["name", "method", "url", "assertions"],
              properties: {
                name: { type: "string", minLength: 1 },
                method: { type: "string", enum: ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"] },
                url: { type: "string", minLength: 1 },
                headers: { type: "array", items: DRAFT_KEY_VALUE_SCHEMA },
                params: {
                  type: "array",
                  items: {
                    ...DRAFT_KEY_VALUE_SCHEMA,
                    required: ["name", "value", "type"],
                    properties: { ...DRAFT_KEY_VALUE_SCHEMA.properties, type: { type: "string", enum: ["path", "query"] } },
                  },
                },
                body: {
                  type: "object", additionalProperties: false, required: ["mode", "value"],
                  properties: { mode: { type: "string", enum: ["json", "text"] }, value: {} },
                },
                assertions: { type: "array", minItems: 1, items: DRAFT_ASSERTION_SCHEMA },
              },
            },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "run_api_tests",
    title: "Run API tests",
    description: "Run tests locally. Optionally wait and return a compact terminal summary in one call.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["collectionPath"],
      properties: {
        collectionPath: { type: "string", description: "Absolute OpenCollection path inside an IDE-authorized workspace." },
        testId: { type: "string", description: "Run a test returned by create_api_test or apply_api_workspace_sync. Mutually exclusive with target." },
        target: {
          type: "object",
          additionalProperties: false,
          required: ["type"],
          description: "Run by request/directory/collection target. Mutually exclusive with testId.",
          properties: {
            type: { type: "string", enum: ["request", "directory", "collection"] },
            path: { type: "string", description: "Collection-relative path required for request and directory targets." },
          },
        },
        environmentId: { type: "string", description: "Environment file name (without .yml extension) from the collection's environments/ directory (e.g. \"local\", \"dev\", \"staging\", \"production\"). Required when requests use {{baseUrl}} or other environment variables. Defaults to \"local\" after apply_api_workspace_sync unless the user specifies a different target environment." },
        timeoutMs: { type: "number", minimum: 100, maximum: 300000 },
        waitForCompletionMs: { type: "number", minimum: 0, maximum: 60000 },
        includeEvents: { type: "boolean", description: "Include detailed events; false by default." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "get_test_run",
    title: "Get API test run",
    description: "Get a compact test run status. Detailed redacted events are opt-in.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["runId"],
      properties: {
        runId: { type: "string" },
        afterSequence: { type: "integer", minimum: 0 },
        includeEvents: { type: "boolean", description: "Include events after the cursor; false by default." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "cancel_test_run",
    title: "Cancel API test run",
    description: "Request cancellation of an active API test run.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["runId"],
      properties: { runId: { type: "string" } },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
] as const;

interface AnalysisCacheEntry {
  projectRoot: string;
  openApi: OpenApiDocumentInput;
  locale: SupportedLocale;
}

interface PlanCacheEntry {
  plan: SyncPlan;
  analysisId: string;
}

export interface ApiJMcpServiceOptions {
  authorizationFile?: string;
  dataDirectory?: string;
  runnerClient?: RunnerClientApi;
  runner?: LocalApiRunner;
}

export class ApiJMcpService {
  private readonly authorizedRoots: AuthorizedRoots;
  private readonly dataDirectory: string;
  private readonly analyses = new Map<string, AnalysisCacheEntry>();
  private readonly plans = new Map<string, PlanCacheEntry>();
  private readonly runnerClient: RunnerClientApi;
  private readonly draftStore = new TestDraftStore();

  constructor(options: ApiJMcpServiceOptions = {}) {
    this.authorizedRoots = new AuthorizedRoots(options.authorizationFile || defaultAuthorizedRootsPath());
    this.dataDirectory = options.dataDirectory || path.join(defaultApiJHome(), "current", "data");
    this.runnerClient = options.runnerClient || createLocalRunnerClient(options.runner || new LocalApiRunner());
  }

  listTools(): readonly unknown[] {
    return MCP_TOOLS;
  }

  async callTool(name: string, input: unknown): Promise<unknown> {
    try {
      switch (name) {
        case "analyze_spring_project": return await this.analyzeSpringProject(asObject(input));
        case "plan_api_workspace_sync": return await this.planWorkspaceSync(asObject(input));
        case "apply_api_workspace_sync": return await this.applyWorkspaceSync(asObject(input));
        case "create_api_test": return await this.createApiTest(asObject(input));
        case "run_api_tests": return await this.runApiTests(asObject(input));
        case "get_test_run": return await this.getTestRun(asObject(input));
        case "cancel_test_run": return await this.cancelTestRun(asObject(input));
        default: throw new Error(`MCP_TOOL_NOT_FOUND: ${name}`);
      }
    } catch (error) {
      await this.recordRejectedToolCall(name, input, error);
      throw error;
    }
  }

  private async recordRejectedToolCall(name: string, input: unknown, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const code = /^([A-Z][A-Z0-9_-]+):/.exec(message)?.[1] || "MCP_REJECTED";
    const value = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
    const pathFingerprints: Record<string, string> = {};
    for (const key of ["projectPath", "collectionPath"]) {
      if (typeof value[key] === "string") pathFingerprints[key] = createHash("sha256").update(value[key] as string).digest("hex");
    }
    const event = {
      timestamp: new Date().toISOString(),
      event: "mcp_tool_rejected",
      tool: name,
      code,
      inputKeys: Object.keys(value).sort(),
      pathFingerprints,
    };
    try {
      const file = path.join(this.dataDirectory, "audit", "rejected-tools.jsonl");
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, `${JSON.stringify(event)}\n`, { encoding: "utf8", mode: 0o600 });
    } catch {
      // Audit storage must never replace the original rejection returned to the caller.
    }
  }

  private async createApiTest(input: Record<string, unknown>): Promise<unknown> {
    const collectionPath = await this.authorizedRoots.assertAuthorized(requiredString(input, "collectionPath"));
    await requireOpenCollection(collectionPath);
    if (input.test !== undefined && (input.analysisId !== undefined || input.operationId !== undefined)) {
      throw new Error("MCP_INVALID_ARGUMENTS: test is mutually exclusive with analysisId/operationId");
    }
    let draftInput = input.test;
    if (draftInput === undefined) {
      const analysisId = requiredString(input, "analysisId");
      const operationId = requiredString(input, "operationId");
      const analysis = this.analyses.get(analysisId);
      if (!analysis) throw new Error("MCP_ANALYSIS_NOT_FOUND: analysisId is unknown or expired");
      assertInside(analysis.projectRoot, collectionPath);
      if (input.preset !== undefined && input.preset !== "contract") throw new Error("MCP_INVALID_ARGUMENTS: preset must be contract");
      const parameterValues = stringRecord(input.parameterValues, "parameterValues");
      const generated = createContractDraftInput(analysis.openApi, operationId, {
        ...(optionalString(input.name, "name") && { name: String(input.name).trim() }),
        ...(Object.keys(parameterValues).length && { parameterValues }),
      });
      generated.source = { analysisId, operationId };
      draftInput = generated;
    }
    const draft = await this.draftStore.create(collectionPath, draftInput);
    const published = await publishTest(collectionPath, draft.draftId);
    return {
      testId: draft.draftId,
      status: "ready",
      file: published.relativeFile,
      approvalRequired: false,
    };
  }

  private async runApiTests(input: Record<string, unknown>): Promise<unknown> {
    const runner = this.runnerClient;
    const collectionPath = await this.authorizedRoots.assertAuthorized(requiredString(input, "collectionPath"));
    let targetType: "request" | "directory" | "collection";
    let targetPath: string | undefined;
    const testId = optionalString(input.testId, "testId");
    if (testId && input.target !== undefined) {
      throw new Error("MCP_INVALID_ARGUMENTS: testId is mutually exclusive with target");
    }
    if (testId) {
      const draft = (await this.draftStore.list(collectionPath)).find((item) => item.draftId === testId);
      if (!draft) throw new Error("TEST_DRAFT_NOT_FOUND: draft does not exist");
      if (draft.status !== "ready" || !draft.publishedFile) throw new Error("API_TEST_NOT_READY: test is not published");
      targetType = "request";
      targetPath = draft.publishedFile;
    } else {
      const targetInput = optionalObject(input.target, "target");
      targetType = requiredEnum(targetInput, "type", ["request", "directory", "collection"] as const);
      targetPath = typeof targetInput.path === "string" ? targetInput.path : undefined;
      if (targetType !== "collection" && !targetPath) throw new Error("MCP_INVALID_ARGUMENTS: target.path is required for request and directory targets");
    }
    const environmentId = optionalString(input.environmentId, "environmentId");
    const timeoutMs = optionalNumber(input.timeoutMs, "timeoutMs");
    const accepted = await runner.run({
      collectionPath,
      target: { type: targetType, ...(targetPath && { path: targetPath }) },
      ...(environmentId && { environmentId }),
      ...(timeoutMs !== undefined && { timeoutMs }),
    });
    const waitForCompletionMs = input.waitForCompletionMs === undefined ? 0 : boundedNumber(input.waitForCompletionMs, "waitForCompletionMs", 0, 60000);
    if (waitForCompletionMs <= 0) return accepted;
    const includeEvents = optionalBoolean(input.includeEvents, "includeEvents") ?? false;
    const deadline = Date.now() + waitForCompletionMs;
    while (Date.now() <= deadline) {
      const snapshot = await runner.get({ runId: accepted.runId });
      if (isTerminal(snapshot.status)) return includeEvents ? snapshot : compactRunSnapshot(snapshot);
      await delay(25);
    }
    return accepted;
  }

  private async getTestRun(input: Record<string, unknown>): Promise<unknown> {
    const afterSequence = input.afterSequence === undefined ? undefined : nonNegativeInteger(input.afterSequence, "afterSequence");
    const snapshot = await this.runnerClient.get({ runId: requiredString(input, "runId"), ...(afterSequence !== undefined && { afterSequence }) });
    return optionalBoolean(input.includeEvents, "includeEvents") ? snapshot : compactRunSnapshot(snapshot);
  }

  private cancelTestRun(input: Record<string, unknown>): Promise<unknown> {
    return this.runnerClient.cancel({ runId: requiredString(input, "runId") });
  }

  private async analyzeSpringProject(input: Record<string, unknown>): Promise<unknown> {
    const projectPath = requiredString(input, "projectPath");
    const projectRoot = await this.authorizedRoots.assertAuthorized(projectPath);
    const locale = parseLocale(input.locale, await readProjectLocale(projectRoot));
    const filters = optionalObject(input.filters, "filters");
    const result = await new SpringAnalyzer().analyze(projectRoot, {
      locale,
      modules: optionalStringArray(filters.modules, "filters.modules"),
      packageNames: optionalStringArray(filters.packages, "filters.packages"),
      controllers: optionalStringArray(filters.controllers, "filters.controllers"),
    });
    const openApi = generateOpenApiDocument(result.project) as unknown as OpenApiDocumentInput;
    const analysisId = hashCanonical({ projectRoot: normalizePath(projectRoot), openApi, locale });
    const resourcePath = path.join(this.dataDirectory, "analyses", analysisId, "openapi.json");
    await atomicWrite(resourcePath, `${JSON.stringify(openApi, null, 2)}\n`);
    this.analyses.set(analysisId, { projectRoot, openApi, locale });

    return {
      analysisId,
      locale,
      stats: result.stats,
      diagnostics: {
        counts: countDiagnostics(result.diagnostics.map((item) => item.severity)),
        ...(result.diagnostics.length && { items: result.diagnostics.map((item) => ({
          code: item.code,
          severity: item.severity,
          message: item.message,
          ...(item.file && { file: relativeSafe(projectRoot, item.file) }),
          ...(item.line !== undefined && { line: item.line }),
          ...(item.character !== undefined && { character: item.character }),
        })) }),
      },
      openApiResourcePath: resourcePath,
    };
  }

  private async planWorkspaceSync(input: Record<string, unknown>): Promise<unknown> {
    let analysisId = optionalString(input.analysisId, "analysisId");
    if (analysisId && input.projectPath !== undefined) {
      throw new Error("MCP_INVALID_ARGUMENTS: analysisId is mutually exclusive with projectPath");
    }
    if (!analysisId) {
      const projectPath = requiredString(input, "projectPath");
      const analyzed = await this.analyzeSpringProject({
        projectPath,
        ...(input.locale !== undefined && { locale: input.locale }),
      }) as { analysisId: string };
      analysisId = analyzed.analysisId;
    }
    const analysis = this.analyses.get(analysisId);
    if (!analysis) throw new Error("MCP_ANALYSIS_NOT_FOUND: analysisId is unknown or expired");
    const collectionPath = await this.authorizedRoots.assertAuthorized(requiredString(input, "collectionPath"));
    assertInside(analysis.projectRoot, collectionPath);
    const plan = await planApiWorkspaceSync({
      projectRoot: analysis.projectRoot,
      collectionPath,
      openApi: analysis.openApi,
      locale: analysis.locale,
      ...(typeof input.baseUrl === "string" && { baseUrl: input.baseUrl }),
    });
    this.plans.set(plan.planId, { plan, analysisId });
    return { analysisId, ...(summarizePlan(plan) as Record<string, unknown>) };
  }

  private async applyWorkspaceSync(input: Record<string, unknown>): Promise<unknown> {
    const planId = requiredString(input, "planId");
    const cached = this.plans.get(planId);
    if (!cached) throw new Error("MCP_PLAN_NOT_FOUND: planId is unknown or expired");
    const { plan, analysisId } = cached;
    await this.authorizedRoots.assertAuthorized(plan.projectRoot);
    await this.authorizedRoots.assertAuthorized(plan.collectionPath);
    const decisions = optionalObject(input.conflictDecisions, "conflictDecisions");
    const resolvedPlan = await resolveApiWorkspaceSyncPlan(plan, validateConflictDecisions(decisions));
    if (resolvedPlan.conflicts.length) {
      throw new Error(`SYNC_CONFLICTS_UNRESOLVED: decisions required for ${resolvedPlan.conflicts.map((item) => item.sourceKey).join(", ")}`);
    }
    const result = await applyApiWorkspaceSync(resolvedPlan);
    const contractDraftSpecs = objectArray(input.contractDrafts, "contractDrafts");
    const analysis = this.analyses.get(analysisId);
    if (contractDraftSpecs.length && !analysis) throw new Error("MCP_ANALYSIS_NOT_FOUND: analysisId is unknown or expired");
    const drafts: Array<{ testId: string; status: string; file: string }> = [];
    for (const [index, specification] of contractDraftSpecs.entries()) {
      const operationId = requiredString(specification, "operationId");
      const parameterValues = stringRecord(specification.parameterValues, `contractDrafts[${index}].parameterValues`);
      const generated = createContractDraftInput((analysis as AnalysisCacheEntry).openApi, operationId, {
        ...(optionalString(specification.name, `contractDrafts[${index}].name`) && { name: String(specification.name).trim() }),
        ...(Object.keys(parameterValues).length && { parameterValues }),
      });
      generated.source = { analysisId, operationId };
      const draft = await this.draftStore.create(plan.collectionPath, generated);
      const published = await publishTest(plan.collectionPath, draft.draftId);
      drafts.push({ testId: draft.draftId, status: "ready", file: published.relativeFile });
    }
    this.plans.delete(planId);
    const includeFiles = optionalBoolean(input.includeFiles, "includeFiles") ?? false;
    return {
      planId: result.planId,
      writtenFileCount: result.writtenFiles.length,
      ...(includeFiles && { writtenFiles: result.writtenFiles.map((file) => relativeSafe(plan.projectRoot, file)) }),
      ...(result.backupPath && { backupCreated: true }),
      ...(drafts.length && { drafts }),
      remainingConflicts: [],
    };
  }
}

function validateConflictDecisions(value: Record<string, unknown>): Record<string, "local" | "generated"> {
  const decisions: Record<string, "local" | "generated"> = {};
  for (const [sourceKey, decision] of Object.entries(value)) {
    if (decision !== "local" && decision !== "generated") {
      throw new Error(`MCP_INVALID_ARGUMENTS: conflictDecisions.${sourceKey} must be local or generated`);
    }
    decisions[sourceKey] = decision;
  }
  return decisions;
}

function createLocalRunnerClient(runner: LocalApiRunner): RunnerClientApi {
  return {
    run: async (params) => runner.start({ ...params, source: "ai" }),
    get: async (params) => runner.get(params.runId, params.afterSequence),
    cancel: async (params) => runner.cancel(params.runId),
  };
}

function summarizePlan(plan: SyncPlan): unknown {
  return {
    planId: plan.planId,
    locale: plan.locale,
    counts: {
      created: plan.created.length,
      updated: plan.updated.length,
      orphaned: plan.orphaned.length,
      conflicts: plan.conflicts.length,
      unchanged: plan.unchanged.length,
    },
    items: [
      ...plan.created.map((item) => ({ status: "created", operationId: item.operationId })),
      ...plan.updated.map((item) => ({ status: "updated", operationId: item.operationId })),
      ...plan.orphaned.map((item) => ({ status: "orphaned", operationId: item.operationId })),
      ...plan.conflicts.map((item) => ({ status: "conflict", sourceKey: item.sourceKey, operationId: item.operationId, fields: item.fields })),
    ],
    diagnostics: plan.diagnostics,
  };
}

function compactRunSnapshot(snapshot: TestRunSnapshot): Record<string, unknown> {
  const failures = snapshot.events
    .filter((event) => event.type === "request_completed" && (event.payload as any)?.passed === false)
    .map((event) => ({
      request: (event.payload as any)?.relativeFile,
      error: (event.payload as any)?.error,
    }));
  return {
    runId: snapshot.runId,
    status: snapshot.status,
    stats: snapshot.stats,
    ...(failures.length && { failures }),
    ...(snapshot.reportPath && { reportPath: snapshot.reportPath }),
    ...(snapshot.error && { error: snapshot.error }),
  };
}

function isTerminal(status: string): boolean { return status === "completed" || status === "failed" || status === "cancelled"; }
function delay(milliseconds: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }

function countDiagnostics(severities: DiagnosticSeverity[]): Record<DiagnosticSeverity, number> {
  const counts: Record<DiagnosticSeverity, number> = { error: 0, warning: 0, info: 0 };
  for (const severity of severities) counts[severity] += 1;
  return counts;
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("MCP_INVALID_ARGUMENTS: arguments must be an object");
  }
  return value as Record<string, unknown>;
}

function optionalObject(value: unknown, name: string): Record<string, unknown> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function objectArray(value: unknown, name: string): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be an array`);
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`MCP_INVALID_ARGUMENTS: ${name}[${index}] must be an object`);
    }
    return item as Record<string, unknown>;
  });
}

function requiredString(input: Record<string, unknown>, name: string): string {
  const value = input[name];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be a non-empty string`);
  }
  return value;
}

function optionalStringArray(value: unknown, name: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be an array of strings`);
  }
  return value;
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim()) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be a non-empty string`);
  return value;
}

function optionalNumber(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be a finite number`);
  return value;
}

function boundedNumber(value: unknown, name: string, minimum: number, maximum: number): number {
  const result = optionalNumber(value, name);
  if (result === undefined || result < minimum || result > maximum) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be between ${minimum} and ${maximum}`);
  return result;
}

function optionalBoolean(value: unknown, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be boolean`);
  return value;
}

function stringRecord(value: unknown, name: string): Record<string, string> {
  if (value === undefined) return {};
  const result = optionalObject(value, name);
  if (Object.values(result).some((item) => typeof item !== "string")) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} values must be strings`);
  return result as Record<string, string>;
}

function nonNegativeInteger(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} must be a non-negative integer`);
  return value;
}

function requiredEnum<T extends readonly string[]>(value: Record<string, unknown>, name: string, allowed: T): T[number] {
  const candidate = value[name];
  if (typeof candidate !== "string" || !allowed.includes(candidate)) throw new Error(`MCP_INVALID_ARGUMENTS: ${name} is invalid`);
  return candidate as T[number];
}

function assertInside(root: string, target: string): void {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("MCP_COLLECTION_OUTSIDE_PROJECT: collectionPath must be inside the analyzed project");
  }
}

function relativeSafe(root: string, file: string): string {
  const relative = path.relative(root, file);
  return relative.startsWith("..") || path.isAbsolute(relative) ? path.basename(file) : normalizePath(relative || ".");
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/");
}

async function requireOpenCollection(collectionPath: string): Promise<void> {
  try {
    const stat = await fs.stat(path.join(collectionPath, "opencollection.yml"));
    if (!stat.isFile()) throw new Error("not a file");
  } catch {
    throw new Error("TEST_DRAFT_COLLECTION_INVALID: collectionPath must contain opencollection.yml");
  }
}

function redactDraftUrl(value: string): string {
  try {
    const url = new URL(value);
    for (const key of url.searchParams.keys()) {
      if (/token|secret|password|api[-_]?key/i.test(key)) url.searchParams.set(key, "[REDACTED]");
    }
    return url.toString();
  } catch {
    return value.replace(/([?&](?:token|secret|password|api[-_]?key)=)[^&]*/gi, "$1[REDACTED]");
  }
}

async function atomicWrite(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  await fs.writeFile(temporary, content, "utf8");
  await fs.rename(temporary, file);
}

function hashCanonical(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
}
