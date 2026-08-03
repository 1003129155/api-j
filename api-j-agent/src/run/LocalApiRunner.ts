import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { parse } from "yaml";
import { redactError, redactSensitive } from "./Redaction";
import { RequestReport, RunEvent, RunReport, RunRequest, RunStats, RunStatus, TestRunSnapshot } from "./types";
import { resolveProjectMetadataDirectory } from "../workspace/ProjectLayout";

interface ActiveRun {
  request: RunRequest;
  status: RunStatus;
  events: RunEvent[];
  stats: RunStats;
  controller: AbortController;
  report?: RunReport;
  reportPath?: string;
  error?: string;
}

export class LocalApiRunner {
  private readonly runs = new Map<string, ActiveRun>();

  constructor(private readonly onEvent: (event: RunEvent) => void = () => undefined) {}

  start(request: RunRequest): { runId: string; accepted: true; status: RunStatus } {
    const runId = randomUUID();
    const run: ActiveRun = {
      request,
      status: "accepted",
      events: [],
      stats: emptyStats(),
      controller: new AbortController(),
    };
    this.runs.set(runId, run);
    void this.execute(runId, run);
    return { runId, accepted: true, status: run.status };
  }

  get(runId: string, afterSequence = 0): TestRunSnapshot {
    const run = this.runs.get(runId);
    if (!run) throw new Error("RUN_NOT_FOUND: runId is unknown");
    return {
      runId,
      status: run.status,
      events: run.events.filter((event) => event.sequence > afterSequence),
      stats: { ...run.stats },
      ...(run.reportPath && { reportPath: run.reportPath }),
      ...(run.error && { error: run.error }),
    };
  }

  cancel(runId: string): { accepted: boolean; status: RunStatus } {
    const run = this.runs.get(runId);
    if (!run) throw new Error("RUN_NOT_FOUND: runId is unknown");
    if (["completed", "cancelled", "failed"].includes(run.status)) return { accepted: false, status: run.status };
    run.controller.abort();
    return { accepted: true, status: "cancelled" };
  }

  private async execute(runId: string, run: ActiveRun): Promise<void> {
    const startedAt = new Date().toISOString();
    run.status = "running";
    this.emit(runId, run, "run_started", { collectionPath: run.request.collectionPath, target: run.request.target });
    const reports: RequestReport[] = [];
    let terminalStatus: RunStatus = "completed";
    let terminalType: RunEvent["type"] = "run_completed";
    try {
      const environment = await loadEnvironment(run.request.collectionPath, run.request.environmentId);
      const requestFiles = await collectRequestFiles(run.request.collectionPath, run.request.target ?? { type: "collection" });
      run.stats.total = requestFiles.length;
      for (const requestFile of requestFiles) {
        if (run.controller.signal.aborted) throw abortError();
        const report = await this.executeRequest(runId, run, requestFile, environment);
        reports.push(report);
        run.stats.completed += 1;
        report.passed ? run.stats.passed += 1 : run.stats.failed += 1;
      }
    } catch (error: any) {
      if (run.controller.signal.aborted || error?.name === "AbortError") {
        terminalStatus = "cancelled";
        terminalType = "run_cancelled";
      } else {
        terminalStatus = "failed";
        terminalType = "run_failed";
        run.error = redactError(error);
      }
    }
    const report: RunReport = {
      protocolVersion: 1,
      runId,
      source: run.request.source,
      status: terminalStatus,
      startedAt,
      completedAt: new Date().toISOString(),
      stats: { ...run.stats },
      requests: reports,
      ...(run.error && { error: run.error }),
    };
    try {
      run.reportPath = await writeReport(run.request.collectionPath, report);
      run.report = report;
      run.status = terminalStatus;
      this.emit(runId, run, terminalType, { ...(run.error && { error: run.error }), stats: run.stats, reportPath: run.reportPath });
    } catch (error) {
      run.status = "failed";
      run.error = redactError(error);
      this.emit(runId, run, "run_failed", { error: run.error, stats: run.stats });
    }
  }

  private async executeRequest(
    runId: string,
    run: ActiveRun,
    requestFile: string,
    variables: Record<string, string>
  ): Promise<RequestReport> {
    const relativeFile = slash(path.relative(run.request.collectionPath, requestFile));
    const model = parse(await fs.readFile(requestFile, "utf8")) as any;
    if (model?.info?.type !== "http" || !model.http) throw new Error(`RUN_INVALID_REQUEST: ${relativeFile}`);
    const request = buildHttpRequest(model.http, variables);
    const name = String(model.info.name || path.basename(requestFile));
    this.emit(runId, run, "request_started", { relativeFile, name, method: request.method, url: redactUrl(request.url) });
    const started = Date.now();
    let status: number | undefined;
    let passed = false;
    let timedOut = false;
    const assertions: RequestReport["assertions"] = [];
    try {
      const timeoutMs = normalizeTimeout(run.request.timeoutMs);
      const requestController = new AbortController();
      const abortRequest = () => requestController.abort();
      run.controller.signal.addEventListener("abort", abortRequest, { once: true });
      if (run.controller.signal.aborted) requestController.abort();
      const timeout = setTimeout(() => {
        timedOut = true;
        requestController.abort();
      }, timeoutMs);
      let response: Response;
      try {
        response = await fetch(request.url, {
          method: request.method,
          headers: request.headers,
          body: request.body,
          signal: requestController.signal,
        });
      } finally {
        clearTimeout(timeout);
        run.controller.signal.removeEventListener("abort", abortRequest);
      }
      status = response.status;
      const responseText = (await response.text()).slice(0, 64 * 1024);
      const durationMs = Date.now() - started;
      this.emit(runId, run, "response_received", redactSensitive({
        relativeFile,
        status,
        durationMs,
        headers: headersToRecord(response.headers),
        body: responseText,
      }));
      const draftAssertions = model.extensions?.["api-j"]?.testDraftAssertions;
      const assertionsToRun = Array.isArray(draftAssertions) ? draftAssertions : model.runtime?.assertions ?? [];
      for (const assertion of assertionsToRun) {
        const result = Array.isArray(draftAssertions)
          ? evaluateDraftAssertion(assertion, { status: response.status, body: responseText })
          : evaluateAssertion(assertion, { status: response.status, body: responseText });
        assertions.push(result);
        result.passed ? run.stats.assertionsPassed += 1 : run.stats.assertionsFailed += 1;
        this.emit(runId, run, "assertion_completed", { relativeFile, ...result });
      }
      const expectsFailureStatus = Array.isArray(draftAssertions) && draftAssertions.some((item: any) => item?.kind === "auth-failure");
      passed = (response.ok || expectsFailureStatus) && assertions.every((item) => item.passed);
      const report: RequestReport = { relativeFile, name, method: request.method, url: redactUrl(request.url), status, durationMs, passed, assertions };
      this.emit(runId, run, "request_completed", report);
      return report;
    } catch (error: any) {
      if (run.controller.signal.aborted) throw error;
      if (timedOut) throw new Error(`RUN_TIMEOUT: request exceeded ${normalizeTimeout(run.request.timeoutMs)}ms`);
      const report: RequestReport = {
        relativeFile,
        name,
        method: request.method,
        url: redactUrl(request.url),
        ...(status !== undefined && { status }),
        durationMs: Date.now() - started,
        passed: false,
        assertions,
        error: redactError(error),
      };
      this.emit(runId, run, "request_completed", report);
      return report;
    }
  }

  private emit(runId: string, run: ActiveRun, type: RunEvent["type"], payload: unknown): void {
    const event: RunEvent = {
      protocolVersion: 1,
      runId,
      sequence: run.events.length + 1,
      timestamp: new Date().toISOString(),
      source: run.request.source,
      type,
      payload: redactSensitive(payload),
    };
    run.events.push(event);
    this.onEvent(event);
  }
}

async function collectRequestFiles(collectionPath: string, target: NonNullable<RunRequest["target"]>): Promise<string[]> {
  const root = path.resolve(collectionPath);
  let targetPath = root;
  if (target.type !== "collection") {
    if (!target.path) throw new Error("RUN_TARGET_PATH_REQUIRED: request and directory targets require path");
    targetPath = path.resolve(root, target.path);
    assertInside(root, targetPath);
  }
  if (target.type === "request") {
    if (path.extname(targetPath).toLowerCase() !== ".yml") throw new Error("RUN_TARGET_INVALID: request target must be a .yml file");
    return [targetPath];
  }
  const files: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        const relative = slash(path.relative(root, entryPath));
        if (relative === "environments" || relative === ".api-testing" || relative.startsWith(".api-testing/") || relative === ".api-j" || relative.startsWith(".api-j/")) continue;
        await visit(entryPath);
      } else if (entry.isFile() && entry.name.endsWith(".yml") && entry.name !== "opencollection.yml" && entry.name !== "folder.yml") {
        files.push(entryPath);
      }
    }
  };
  await visit(targetPath);
  return files;
}

async function loadEnvironment(collectionPath: string, environmentId?: string): Promise<Record<string, string>> {
  if (!environmentId) return {};
  if (!/^[\w.-]+$/.test(environmentId)) throw new Error("RUN_ENVIRONMENT_INVALID: environmentId must be a file name");
  const file = path.join(collectionPath, "environments", environmentId.endsWith(".yml") ? environmentId : `${environmentId}.yml`);
  assertInside(path.join(collectionPath, "environments"), file);
  const model = parse(await fs.readFile(file, "utf8")) as any;
  return Object.fromEntries((model.variables ?? []).filter((item: any) => item?.name && item.disabled !== true).map((item: any) => [String(item.name), String(item.value ?? "")]));
}

function buildHttpRequest(http: any, variables: Record<string, string>): { method: string; url: string; headers: Record<string, string>; body?: string } {
  let url = interpolate(String(http.url || ""), variables);
  const query = new URLSearchParams();
  for (const parameter of http.params ?? []) {
    if (parameter.disabled === true) continue;
    const name = String(parameter.name || "");
    const value = interpolate(String(parameter.value ?? ""), variables);
    if (parameter.type === "path") {
      url = url.replace(new RegExp(`\\{${escapeRegex(name)}\\}|:${escapeRegex(name)}(?=/|$)`, "g"), encodeURIComponent(value));
    } else if (parameter.type === "query") {
      query.append(name, value);
    }
  }
  if ([...query.keys()].length) url += `${url.includes("?") ? "&" : "?"}${query.toString()}`;
  const headers: Record<string, string> = {};
  for (const header of http.headers ?? []) {
    if (header.disabled !== true && header.name) headers[String(header.name)] = interpolate(String(header.value ?? ""), variables);
  }
  let body: string | undefined;
  if (http.body?.mode === "json" && http.body.json !== undefined) {
    body = interpolate(typeof http.body.json === "string" ? http.body.json : JSON.stringify(http.body.json), variables);
    if (!Object.keys(headers).some((name) => name.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  } else if (http.body?.mode === "text" && http.body.text !== undefined) {
    body = interpolate(String(http.body.text), variables);
  }
  return { method: String(http.method || "GET").toUpperCase(), url, headers, ...(body !== undefined && { body }) };
}

function evaluateAssertion(assertion: any, response: { status: number; body: string }): RequestReport["assertions"][number] {
  const expression = String(assertion.expression || "");
  const operator = String(assertion.operator || "eq");
  const actual = resolveResponseExpression(expression, response);
  const expected = assertion.value;
  const passed = compareAssertion(actual, operator, expected);
  return { expression, operator, passed, ...(!passed && { message: `Expected ${expression} ${operator} ${String(expected)}` }) };
}

function evaluateDraftAssertion(assertion: any, response: { status: number; body: string }): RequestReport["assertions"][number] {
  const kind = String(assertion.kind || "");
  if (kind === "status") return assertionResult("res.status", "eq", response.status === assertion.status, assertion.status);
  if (kind === "auth-failure") {
    const statuses = Array.isArray(assertion.statuses) ? assertion.statuses : [];
    return assertionResult("res.status", "in", statuses.includes(response.status), statuses);
  }
  const body = parseJsonBody(response.body);
  if (kind === "required") {
    const paths = Array.isArray(assertion.paths) ? assertion.paths.map(String) : [];
    const missing = paths.filter((item: string) => resolveJsonPath(body, item) === undefined);
    return assertionResult("res.body", "required", missing.length === 0, paths, missing.length ? `Missing required paths: ${missing.join(", ")}` : undefined);
  }
  if (kind === "boundary") {
    const expression = `res.body.${String(assertion.path || "")}`;
    return assertionResult(expression, String(assertion.operator || ""), compareAssertion(resolveJsonPath(body, String(assertion.path || "")), String(assertion.operator || ""), assertion.value), assertion.value);
  }
  if (kind === "schema") {
    const validation = validateJsonSchema(body, assertion.schema, "$");
    return assertionResult("res.body", "schema", validation.valid, "JSON Schema", validation.message);
  }
  return assertionResult("res.body", kind || "unknown", false, undefined, `Unsupported draft assertion kind: ${kind}`);
}

function assertionResult(expression: string, operator: string, passed: boolean, expected: unknown, message?: string): RequestReport["assertions"][number] {
  return { expression, operator, passed, ...(!passed && { message: message || `Expected ${expression} ${operator} ${String(expected)}` }) };
}

function resolveResponseExpression(expression: string, response: { status: number; body: string }): unknown {
  if (expression === "res.status") return response.status;
  if (expression === "res.body") return response.body;
  if (expression.startsWith("res.body.")) return resolveJsonPath(parseJsonBody(response.body), expression.slice("res.body.".length));
  return undefined;
}

function compareAssertion(actual: unknown, operator: string, expected: unknown): boolean {
  if (operator === "eq") return scalarEqual(actual, expected);
  if (operator === "neq") return !scalarEqual(actual, expected);
  if (operator === "gt") return Number(actual) > Number(expected);
  if (operator === "gte") return Number(actual) >= Number(expected);
  if (operator === "lt") return Number(actual) < Number(expected);
  if (operator === "lte") return Number(actual) <= Number(expected);
  if (operator === "contains") return typeof actual === "string" ? actual.includes(String(expected)) : Array.isArray(actual) && actual.some((item) => scalarEqual(item, expected));
  if (operator === "notContains") return !compareAssertion(actual, "contains", expected);
  if (operator === "in" || operator === "notIn") {
    const values = Array.isArray(expected) ? expected : String(expected).replace(/^\[|\]$/g, "").split(",").map((item) => item.trim());
    const included = values.some((item) => scalarEqual(actual, item));
    return operator === "in" ? included : !included;
  }
  if (operator === "between") {
    const values = Array.isArray(expected) ? expected : String(expected).split(",").map((item) => item.trim());
    return values.length === 2 && Number(actual) >= Number(values[0]) && Number(actual) <= Number(values[1]);
  }
  if (operator === "isDefined") return actual !== undefined;
  if (operator === "isUndefined") return actual === undefined;
  if (operator === "isNull") return actual === null;
  if (operator === "isTruthy") return Boolean(actual);
  if (operator === "isFalsy") return !actual;
  if (operator === "isEmpty") return actual === "" || (Array.isArray(actual) && !actual.length) || (!!actual && typeof actual === "object" && !Object.keys(actual as object).length);
  if (operator === "isNotEmpty") return !compareAssertion(actual, "isEmpty", undefined);
  if (operator === "isNumber") return typeof actual === "number" && Number.isFinite(actual);
  if (operator === "isString") return typeof actual === "string";
  if (operator === "isBoolean") return typeof actual === "boolean";
  if (operator === "isArray") return Array.isArray(actual);
  if (operator === "isJson") return actual !== null && typeof actual === "object";
  if (operator === "length") return (typeof actual === "string" || Array.isArray(actual)) && actual.length === Number(expected);
  if (operator === "startsWith") return String(actual).startsWith(String(expected));
  if (operator === "endsWith") return String(actual).endsWith(String(expected));
  if (operator === "matches" || operator === "notMatches") {
    let matches = false;
    try { matches = new RegExp(String(expected)).test(String(actual)); } catch { matches = false; }
    return operator === "matches" ? matches : !matches;
  }
  return false;
}

function scalarEqual(left: unknown, right: unknown): boolean {
  if (typeof left === "number" && (typeof right === "number" || (typeof right === "string" && right.trim() !== "" && Number.isFinite(Number(right))))) return left === Number(right);
  if (typeof left === "boolean" && typeof right === "string") return left === (right === "true");
  return JSON.stringify(left) === JSON.stringify(right) || String(left) === String(right);
}

function parseJsonBody(value: string): unknown {
  try { return JSON.parse(value); } catch { return undefined; }
}

function resolveJsonPath(value: unknown, jsonPath: string): unknown {
  if (!jsonPath) return value;
  const parts = jsonPath.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  let current: any = value;
  for (const part of parts) {
    if (current === null || current === undefined || (typeof current !== "object" && !Array.isArray(current))) return undefined;
    current = current[part];
  }
  return current;
}

function validateJsonSchema(value: unknown, schema: any, location: string): { valid: boolean; message?: string } {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { valid: false, message: `${location}: schema must be an object` };
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some((type: string) => matchesJsonType(value, type))) return { valid: false, message: `${location}: expected type ${types.join(" or ")}` };
  if (Array.isArray(schema.enum) && !schema.enum.some((item: unknown) => scalarEqual(value, item))) return { valid: false, message: `${location}: value is not in enum` };
  if (Object.prototype.hasOwnProperty.call(schema, "const") && !scalarEqual(value, schema.const)) return { valid: false, message: `${location}: value does not match const` };
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) return { valid: false, message: `${location}: below minimum` };
    if (schema.maximum !== undefined && value > schema.maximum) return { valid: false, message: `${location}: above maximum` };
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return { valid: false, message: `${location}: below exclusiveMinimum` };
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) return { valid: false, message: `${location}: above exclusiveMaximum` };
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) return { valid: false, message: `${location}: shorter than minLength` };
    if (schema.maxLength !== undefined && value.length > schema.maxLength) return { valid: false, message: `${location}: longer than maxLength` };
    if (schema.pattern !== undefined) {
      try { if (!new RegExp(schema.pattern).test(value)) return { valid: false, message: `${location}: does not match pattern` }; }
      catch { return { valid: false, message: `${location}: invalid pattern` }; }
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return { valid: false, message: `${location}: fewer than minItems` };
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return { valid: false, message: `${location}: more than maxItems` };
    if (schema.items) {
      for (let index = 0; index < value.length; index += 1) {
        const result = validateJsonSchema(value[index], schema.items, `${location}[${index}]`);
        if (!result.valid) return result;
      }
    }
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const required of schema.required ?? []) if (!(required in record)) return { valid: false, message: `${location}.${required}: required property is missing` };
    const properties = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
    for (const [key, childSchema] of Object.entries(properties)) {
      if (key in record) {
        const result = validateJsonSchema(record[key], childSchema, `${location}.${key}`);
        if (!result.valid) return result;
      }
    }
    if (schema.additionalProperties === false) {
      const extra = Object.keys(record).find((key) => !(key in properties));
      if (extra) return { valid: false, message: `${location}.${extra}: additional property is not allowed` };
    }
  }
  return { valid: true };
}

function matchesJsonType(value: unknown, type: string): boolean {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

async function writeReport(collectionPath: string, report: RunReport): Promise<string> {
  const reportDirectory = path.join(await resolveProjectMetadataDirectory(collectionPath), "reports");
  await fs.mkdir(reportDirectory, { recursive: true });
  const reportPath = path.join(reportDirectory, `${report.runId}.json`);
  const temporary = path.join(reportDirectory, `.${report.runId}.${process.pid}.tmp`);
  await fs.writeFile(temporary, `${JSON.stringify(redactSensitive(report), null, 2)}\n`, "utf8");
  await fs.rename(temporary, reportPath);
  return reportPath;
}

function interpolate(value: string, variables: Record<string, string>): string {
  return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, name) => variables[String(name)] ?? "");
}

function redactUrl(value: string): string {
  try {
    const url = new URL(value);
    for (const key of url.searchParams.keys()) {
      if (/token|secret|password|api[-_]?key/i.test(key)) url.searchParams.set(key, "[REDACTED]");
    }
    return url.toString();
  } catch {
    return String(redactSensitive(value));
  }
}

function normalizeTimeout(value?: number): number {
  if (value === undefined) return 30_000;
  if (!Number.isFinite(value) || value < 100 || value > 300_000) throw new Error("RUN_TIMEOUT_INVALID: timeoutMs must be between 100 and 300000");
  return Math.floor(value);
}

function emptyStats(): RunStats {
  return { total: 0, completed: 0, passed: 0, failed: 0, assertionsPassed: 0, assertionsFailed: 0 };
}

function headersToRecord(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => { result[key] = value; });
  return result;
}

function abortError(): Error {
  const error = new Error("RUN_CANCELLED");
  error.name = "AbortError";
  return error;
}

function assertInside(root: string, target: string): void {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("RUN_PATH_OUTSIDE_COLLECTION: target is outside collection");
}

function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function slash(value: string): string { return value.replace(/\\/g, "/"); }
