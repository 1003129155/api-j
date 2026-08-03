import { promises as fs } from "fs";
import * as path from "path";
import { SpringAnalyzer } from "../analyzer/SpringAnalyzer";
import { ApiJMcpService, ApiJMcpServiceOptions } from "../mcp/ApiJMcpService";
import { runStdioServer } from "../mcp/JsonRpcServer";
import { LocalApiRunner } from "../run/LocalApiRunner";
import { generateOpenApiDocument } from "../analyzer/OpenApiDocumentGenerator";
import { applyApiWorkspaceSync, planApiWorkspaceSync, resolveApiWorkspaceSyncPlan } from "../sync/ApiWorkspaceSync";
import { OpenApiDocumentInput, SyncConflictDecision } from "../sync/types";
import { draftLanguageInstruction, parseLocale } from "../i18n/Locale";
import { readProjectLocale } from "../workspace/ProjectLayout";

const VERSION = "0.2.0";
const TERMINAL = new Set(["completed", "failed", "cancelled"]);

void main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

async function main(args: string[]): Promise<void> {
  const command = args[0];
  if (!command || command === "--help" || command === "-h" || command === "help") return writeHelp();
  if (command === "--version" || command === "-v" || command === "version") return write({ version: VERSION }, args.includes("--json"));
  if (command === "mcp") return runStdioServer(new ApiJMcpService(parseMcpOptions(args.slice(1))));
  if (command === "analyze") return analyze(args.slice(1));
  if (command === "sync") return sync(args.slice(1));
  if (command === "run") return run(args.slice(1));
  throw new Error(`CLI_COMMAND_NOT_FOUND: ${command}`);
}

async function analyze(args: string[]): Promise<void> {
  const options = parse(args);
  const projectRoot = resolveRequired(options, "project");
  const locale = parseLocale(value(options, "locale"), await readProjectLocale(projectRoot));
  const result = await new SpringAnalyzer().analyze(projectRoot, { locale });
  write({
    projectRoot,
    locale,
    draftLanguageInstruction: draftLanguageInstruction(locale),
    stats: result.stats,
    diagnostics: result.diagnostics.map((item) => ({
      code: item.code,
      severity: item.severity,
      message: item.message,
      ...(item.file && { file: safeRelative(projectRoot, item.file) }),
      ...(item.line !== undefined && { line: item.line }),
      ...(item.character !== undefined && { character: item.character }),
    })),
  }, options.flags.has("json"));
}

async function sync(args: string[]): Promise<void> {
  const options = parse(args);
  const projectRoot = resolveRequired(options, "project");
  const collectionPath = resolveInside(projectRoot, required(options, "collection"));
  const locale = parseLocale(value(options, "locale"), await readProjectLocale(projectRoot));
  const analysis = await new SpringAnalyzer().analyze(projectRoot, { locale });
  const plan = await planApiWorkspaceSync({
    projectRoot,
    collectionPath,
    openApi: generateOpenApiDocument(analysis.project) as unknown as OpenApiDocumentInput,
    locale,
    ...(value(options, "base-url") && { baseUrl: value(options, "base-url") }),
  });
  const summary = summarizePlan(plan);
  if (!options.flags.has("apply")) return write({ applied: false, ...summary }, options.flags.has("json"));
  const decisions: Record<string, SyncConflictDecision> = {};
  for (const decision of values(options, "conflict")) {
    const separator = decision.lastIndexOf("=");
    if (separator <= 0) throw new Error("CLI_ARGUMENT_INVALID: --conflict must be sourceKey=local|generated");
    const choice = decision.slice(separator + 1);
    if (choice !== "local" && choice !== "generated") throw new Error("CLI_ARGUMENT_INVALID: conflict decision must be local or generated");
    decisions[decision.slice(0, separator)] = choice;
  }
  const resolved = await resolveApiWorkspaceSyncPlan(plan, decisions);
  if (resolved.conflicts.length) throw new Error(`SYNC_CONFLICTS_UNRESOLVED: ${resolved.conflicts.map((item) => item.sourceKey).join(", ")}`);
  const result = await applyApiWorkspaceSync(resolved);
  write({ applied: true, ...summary, writtenFiles: result.writtenFiles.map((file) => safeRelative(projectRoot, file)), backupPath: result.backupPath }, options.flags.has("json"));
}

async function run(args: string[]): Promise<void> {
  const options = parse(args);
  const collectionPath = resolveRequired(options, "collection");
  await requireCollection(collectionPath);
  const targets = [value(options, "request"), value(options, "directory"), options.flags.has("all") ? "all" : undefined].filter(Boolean);
  if (targets.length !== 1) throw new Error("CLI_TARGET_REQUIRED: choose exactly one of --request, --directory, or --all");
  const target = value(options, "request")
    ? { type: "request" as const, path: value(options, "request") }
    : value(options, "directory")
      ? { type: "directory" as const, path: value(options, "directory") }
      : { type: "collection" as const };
  const timeoutText = value(options, "timeout");
  const timeoutMs = timeoutText === undefined ? undefined : Number(timeoutText);
  if (timeoutMs !== undefined && !Number.isFinite(timeoutMs)) throw new Error("CLI_ARGUMENT_INVALID: --timeout must be a number");
  const runner = new LocalApiRunner((event) => {
    if (!options.flags.has("json")) process.stderr.write(`[${event.sequence}] ${event.type}\n`);
  });
  const accepted = runner.start({
    collectionPath,
    source: "ci",
    target,
    ...(value(options, "environment") && { environmentId: value(options, "environment") }),
    ...(timeoutMs !== undefined && { timeoutMs }),
  });
  const stop = () => { try { runner.cancel(accepted.runId); } catch {} };
  process.once("SIGINT", stop);
  let snapshot = runner.get(accepted.runId);
  while (!TERMINAL.has(snapshot.status)) {
    await delay(25);
    snapshot = runner.get(accepted.runId);
  }
  process.removeListener("SIGINT", stop);
  write(snapshot, options.flags.has("json"));
  if (snapshot.status !== "completed" || snapshot.stats.failed > 0) process.exitCode = 1;
}

function parseMcpOptions(args: string[]): ApiJMcpServiceOptions {
  const options = parse(args);
  const allowed = new Set(["authorized-roots", "data-directory"]);
  for (const key of options.values.keys()) if (!allowed.has(key)) throw new Error(`MCP_INVALID_STARTUP_ARGUMENT: --${key}`);
  if (options.flags.size) throw new Error(`MCP_INVALID_STARTUP_ARGUMENT: --${[...options.flags][0]}`);
  return {
    ...(value(options, "authorized-roots") && { authorizationFile: resolveRequired(options, "authorized-roots") }),
    ...(value(options, "data-directory") && { dataDirectory: resolveRequired(options, "data-directory") }),
  };
}

interface Parsed { values: Map<string, string[]>; flags: Set<string> }

function parse(args: string[]): Parsed {
  const result: Parsed = { values: new Map(), flags: new Set() };
  const booleanFlags = new Set(["json", "apply", "all"]);
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith("--")) throw new Error(`CLI_ARGUMENT_INVALID: ${token}`);
    const key = token.slice(2);
    if (booleanFlags.has(key)) { result.flags.add(key); continue; }
    const next = args[index + 1];
    if (!next || next.startsWith("--")) throw new Error(`CLI_ARGUMENT_REQUIRED: --${key}`);
    result.values.set(key, [...(result.values.get(key) || []), next]);
    index += 1;
  }
  return result;
}

function required(options: Parsed, name: string): string {
  const result = value(options, name);
  if (!result) throw new Error(`CLI_ARGUMENT_REQUIRED: --${name}`);
  return result;
}
function value(options: Parsed, name: string): string | undefined { return options.values.get(name)?.at(-1); }
function values(options: Parsed, name: string): string[] { return options.values.get(name) || []; }
function resolveRequired(options: Parsed, name: string): string { return path.resolve(required(options, name)); }

function resolveInside(root: string, candidate: string): string {
  const target = path.resolve(root, candidate);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("CLI_PATH_OUTSIDE_PROJECT: collection must stay inside project");
  return target;
}

function safeRelative(root: string, target: string): string {
  const relative = path.relative(root, target);
  return relative.startsWith("..") || path.isAbsolute(relative) ? path.basename(target) : relative.replace(/\\/g, "/");
}

function summarizePlan(plan: any): Record<string, unknown> {
  return {
    planId: plan.planId,
    counts: { created: plan.created.length, updated: plan.updated.length, orphaned: plan.orphaned.length, conflicts: plan.conflicts.length, unchanged: plan.unchanged.length },
    items: [...plan.created.map((item: any) => ({ status: "created", ...item })), ...plan.updated.map((item: any) => ({ status: "updated", ...item })), ...plan.orphaned.map((item: any) => ({ status: "orphaned", ...item })), ...plan.conflicts.map((item: any) => ({ status: "conflict", ...item }))],
    diagnostics: plan.diagnostics,
  };
}

async function requireCollection(collectionPath: string): Promise<void> {
  const stat = await fs.stat(path.join(collectionPath, "opencollection.yml")).catch(() => undefined);
  if (!stat?.isFile()) throw new Error("CLI_COLLECTION_INVALID: opencollection.yml not found");
}

function write(valueToWrite: unknown, json: boolean): void {
  process.stdout.write(json ? `${JSON.stringify(valueToWrite)}\n` : `${JSON.stringify(valueToWrite, null, 2)}\n`);
}

function writeHelp(): void {
  process.stdout.write(`api-J CLI ${VERSION}\n\nUsage:\n  api-j-cli mcp [--authorized-roots FILE] [--data-directory DIR]\n  api-j-cli analyze --project DIR [--locale zh-CN|en-US|ja-JP] [--json]\n  api-j-cli sync --project DIR --collection DIR [--locale zh-CN|en-US|ja-JP] [--base-url URL] [--apply] [--conflict KEY=local|generated] [--json]\n  api-j-cli run --collection DIR (--request FILE | --directory DIR | --all) [--environment ID] [--timeout MS] [--json]\n`);
}

function delay(milliseconds: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }
