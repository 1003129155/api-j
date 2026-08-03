import { createHash } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { isDeepStrictEqual } from "util";
import { DEFAULT_LOCALE } from "../i18n/Locale";
import { readProjectConfig } from "../workspace/ProjectLayout";
import {
  convertOpenApi,
  createCollectionYaml,
  createEnvironmentYaml,
  parseYaml,
  stringifyYaml,
} from "./OpenCollectionConverter";
import {
  ApplyResult,
  OpenCollectionRequestModel,
  PlannedWrite,
  SyncChange,
  SyncConflict,
  SyncConflictDecision,
  SyncInput,
  SyncPlan,
  SyncState,
} from "./types";

const STATE_RELATIVE_PATH = ".api-testing/sync-state.json";

export async function planApiWorkspaceSync(input: SyncInput): Promise<SyncPlan> {
  const projectRoot = path.resolve(input.projectRoot);
  const collectionPath = path.resolve(input.collectionPath);
  assertInside(projectRoot, collectionPath, "Collection path");
  const previousConfig = await readProjectConfig(projectRoot);
  const locale = input.locale ?? previousConfig?.locale ?? DEFAULT_LOCALE;

  const statePath = path.join(projectRoot, STATE_RELATIVE_PATH);
  const previousState = await readState(statePath);
  const openApiHash = hashCanonical(input.openApi);
  const workspaceHash = await hashDirectory(collectionPath);
  const stateHash = hashCanonical(previousState);
  const converted = convertOpenApi(input.openApi);
  const created: SyncChange[] = [];
  const updated: SyncChange[] = [];
  const unchanged: SyncChange[] = [];
  const orphaned: SyncChange[] = [];
  const conflicts: SyncConflict[] = [];
  const conflictCandidates: SyncPlan["conflictCandidates"] = {};
  const writes: PlannedWrite[] = [];
  const nextState: SyncState = {
    schemaVersion: 1,
    analyzerVersion: "0.1.0",
    workspaceFormatVersion: "1.0.0",
    entries: {},
  };

  await addSupportWrite(
    writes,
    path.join(collectionPath, "opencollection.yml"),
    createCollectionYaml(input.openApi.info?.title || "api-J Spring API"),
    projectRoot
  );
  await addSupportWrite(
    writes,
    path.join(collectionPath, "environments", "local.yml"),
    createEnvironmentYaml(input.baseUrl || "http://127.0.0.1:8080"),
    projectRoot
  );
  await addSupportWrite(
    writes,
    path.join(projectRoot, ".api-testing", "project.json"),
    stableJson({ schemaVersion: 1, collectionPath: slash(path.relative(projectRoot, collectionPath)), locale }),
    projectRoot
  );

  const desiredKeys = new Set(converted.map((request) => request.sourceKey));
  for (const request of converted) {
    const previous = previousState.entries[request.sourceKey];
    const relativeFile = previous?.relativeFile || request.relativeFile;
    const absoluteFile = path.join(collectionPath, relativeFile);
    assertInside(collectionPath, absoluteFile, "Request file");
    const currentContent = await readOptional(absoluteFile);
    const currentModel = currentContent ? tryParseRequest(currentContent) : undefined;
    let outputModel = request.model;
    let conflictFields: string[] = [];

    if (previous && currentModel) {
      const merge = threeWayMerge(previous.generatedSnapshot, currentModel, request.model);
      outputModel = merge.value as OpenCollectionRequestModel;
      conflictFields = merge.conflicts;
    } else if (!previous && currentContent) {
      conflictFields = ["$"];
    }

    const change = describeChange(request.sourceKey, request.operationId, relativeFile, request.model);
    if (conflictFields.length) {
      conflicts.push({ ...change, fields: conflictFields });
      conflictCandidates[request.sourceKey] = {
        sourceKey: request.sourceKey,
        operationId: request.operationId,
        absolutePath: absoluteFile,
        relativeFile,
        currentContent: currentContent as string,
        localModel: currentModel as OpenCollectionRequestModel,
        generatedModel: request.model,
      };
    } else {
      const outputContent = stringifyYaml(outputModel);
      if (currentContent === undefined) {
        created.push(change);
        writes.push(createWrite(absoluteFile, outputContent, null, projectRoot));
      } else if (currentContent !== outputContent) {
        updated.push(change);
        writes.push(createWrite(absoluteFile, outputContent, hashText(currentContent), projectRoot));
      } else {
        unchanged.push(change);
      }
    }

    nextState.entries[request.sourceKey] = conflictFields.length && previous
      ? previous
      : {
        operationId: request.operationId,
        relativeFile,
        sourceHash: hashCanonical(request.model),
        generatedSnapshot: request.model,
        generatedFileHash: hashText(request.content),
        status: "active",
      };
  }

  for (const [sourceKey, previous] of Object.entries(previousState.entries)) {
    if (desiredKeys.has(sourceKey)) continue;
    const absoluteFile = path.join(collectionPath, previous.relativeFile);
    const currentContent = await readOptional(absoluteFile);
    const change = describeChange(sourceKey, previous.operationId, previous.relativeFile, previous.generatedSnapshot);
    orphaned.push(change);
    let snapshot = previous.generatedSnapshot;
    if (currentContent) {
      const currentModel = tryParseRequest(currentContent);
      currentModel.extensions ??= previous.generatedSnapshot.extensions;
      currentModel.extensions["api-j"] = {
        ...currentModel.extensions["api-j"],
        status: "orphaned",
      };
      const outputContent = stringifyYaml(currentModel);
      if (outputContent !== currentContent) {
        writes.push(createWrite(absoluteFile, outputContent, hashText(currentContent), projectRoot));
      }
      snapshot = { ...previous.generatedSnapshot, extensions: currentModel.extensions };
    }
    nextState.entries[sourceKey] = { ...previous, generatedSnapshot: snapshot, status: "orphaned" };
  }

  const stateContent = stableJson(nextState);
  const currentStateContent = await readOptional(statePath);
  if (currentStateContent !== stateContent) {
    writes.push(createWrite(statePath, stateContent, currentStateContent === undefined ? null : hashText(currentStateContent), projectRoot));
  }

  writes.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const planId = hashCanonical({ openApiHash, workspaceHash, stateHash, locale });
  return {
    planId,
    projectRoot,
    collectionPath,
    locale,
    created,
    updated,
    unchanged,
    orphaned,
    conflicts,
    diagnostics: [],
    inputHashes: { openApi: openApiHash, workspace: workspaceHash, state: stateHash },
    writes,
    nextState,
    conflictCandidates,
  };
}

export async function resolveApiWorkspaceSyncPlan(
  plan: SyncPlan,
  decisions: Record<string, SyncConflictDecision>
): Promise<SyncPlan> {
  const nextState = JSON.parse(JSON.stringify(plan.nextState)) as SyncState;
  const unresolved: SyncConflict[] = [];
  const writes = plan.writes.filter((write) => write.relativePath !== STATE_RELATIVE_PATH);

  for (const conflict of plan.conflicts) {
    const decision = decisions[conflict.sourceKey];
    const candidate = plan.conflictCandidates[conflict.sourceKey];
    if (!decision) {
      unresolved.push(conflict);
      continue;
    }
    if (!candidate) throw new Error(`SYNC_CONFLICT_CANDIDATE_MISSING: ${conflict.sourceKey}`);
    if (decision !== "local" && decision !== "generated") {
      throw new Error(`SYNC_CONFLICT_DECISION_INVALID: ${conflict.sourceKey}`);
    }

    const generatedContent = stringifyYaml(candidate.generatedModel);
    nextState.entries[conflict.sourceKey] = {
      operationId: candidate.operationId,
      relativeFile: candidate.relativeFile,
      sourceHash: hashCanonical(candidate.generatedModel),
      generatedSnapshot: candidate.generatedModel,
      generatedFileHash: hashText(generatedContent),
      status: "active",
    };
    if (decision === "generated") {
      writes.push(createWrite(
        candidate.absolutePath,
        generatedContent,
        hashText(candidate.currentContent),
        plan.projectRoot
      ));
    }
  }

  const statePath = path.join(plan.projectRoot, STATE_RELATIVE_PATH);
  const currentStateContent = await readOptional(statePath);
  const stateContent = stableJson(nextState);
  if (currentStateContent !== stateContent) {
    writes.push(createWrite(
      statePath,
      stateContent,
      currentStateContent === undefined ? null : hashText(currentStateContent),
      plan.projectRoot
    ));
  }
  writes.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return { ...plan, conflicts: unresolved, writes, nextState };
}

export async function applyApiWorkspaceSync(plan: SyncPlan): Promise<ApplyResult> {
  if (plan.conflicts.length) {
    throw new Error("SYNC_CONFLICTS_UNRESOLVED: the plan contains unresolved conflicts");
  }
  const currentWorkspaceHash = await hashDirectory(plan.collectionPath);
  const statePath = path.join(plan.projectRoot, STATE_RELATIVE_PATH);
  const currentState = await readState(statePath);
  if (currentWorkspaceHash !== plan.inputHashes.workspace || hashCanonical(currentState) !== plan.inputHashes.state) {
    throw new Error("SYNC_PLAN_STALE: workspace or sync state changed after planning");
  }
  for (const write of plan.writes) {
    const current = await readOptional(write.absolutePath);
    const currentHash = current === undefined ? null : hashText(current);
    if (currentHash !== write.expectedCurrentHash) {
      throw new Error(`SYNC_PLAN_STALE: ${write.relativePath} changed after planning`);
    }
  }

  const originals = new Map<string, string | undefined>();
  const backupRoot = path.join(plan.projectRoot, ".api-testing", "backups", plan.planId);
  const writtenFiles: string[] = [];
  try {
    for (const write of plan.writes) {
      const original = await readOptional(write.absolutePath);
      originals.set(write.absolutePath, original);
      if (original !== undefined) {
        const backupFile = path.join(backupRoot, write.relativePath);
        assertInside(backupRoot, backupFile, "Backup file");
        await fs.mkdir(path.dirname(backupFile), { recursive: true });
        await fs.writeFile(backupFile, original, "utf8");
      }
      await atomicWrite(write.absolutePath, write.content, plan.planId);
      writtenFiles.push(write.absolutePath);
    }
  } catch (error) {
    for (const [file, original] of [...originals.entries()].reverse()) {
      if (original === undefined) {
        await fs.rm(file, { force: true });
      } else {
        await atomicWrite(file, original, `${plan.planId}-rollback`);
      }
    }
    throw error;
  }

  return {
    planId: plan.planId,
    writtenFiles,
    ...(originals.size && { backupPath: backupRoot }),
    statePath,
  };
}

async function addSupportWrite(writes: PlannedWrite[], file: string, content: string, projectRoot: string): Promise<void> {
  const current = await readOptional(file);
  if (current === undefined) {
    writes.push(createWrite(file, content, null, projectRoot));
  }
}

function createWrite(file: string, content: string, expectedCurrentHash: string | null, projectRoot: string): PlannedWrite {
  return {
    absolutePath: file,
    relativePath: slash(path.relative(projectRoot, file)),
    content,
    expectedCurrentHash,
  };
}

function describeChange(sourceKey: string, operationId: string, relativeFile: string, model: OpenCollectionRequestModel): SyncChange {
  return {
    sourceKey,
    operationId,
    relativeFile,
    summary: String(model.info.name || operationId),
  };
}

function tryParseRequest(content: string): OpenCollectionRequestModel {
  const value = parseYaml<OpenCollectionRequestModel>(content);
  if (!value?.info || !value?.http) throw new Error("SYNC_INVALID_REQUEST_FILE: missing info or http block");
  return value;
}

interface MergeResult { value: unknown; conflicts: string[] }

function threeWayMerge(base: unknown, local: unknown, remote: unknown, field = "$" ): MergeResult {
  if (isDeepStrictEqual(local, base)) return { value: remote, conflicts: [] };
  if (isDeepStrictEqual(remote, base)) return { value: local, conflicts: [] };
  if (isDeepStrictEqual(local, remote)) return { value: local, conflicts: [] };
  if (isPlainObject(base) || isPlainObject(local) || isPlainObject(remote)) {
    const keys = new Set([...Object.keys(asObject(base)), ...Object.keys(asObject(local)), ...Object.keys(asObject(remote))]);
    const value: Record<string, unknown> = {};
    const conflicts: string[] = [];
    for (const key of [...keys].sort()) {
      const child = threeWayMerge(asObject(base)[key], asObject(local)[key], asObject(remote)[key], `${field}.${key}`);
      if (child.value !== undefined) value[key] = child.value;
      conflicts.push(...child.conflicts);
    }
    return { value, conflicts };
  }
  if (Array.isArray(base) || Array.isArray(local) || Array.isArray(remote)) {
    const merged = mergeStableArray(asArray(base), asArray(local), asArray(remote), field);
    if (merged) return merged;
  }
  return { value: local, conflicts: [field] };
}

function mergeStableArray(base: unknown[], local: unknown[], remote: unknown[], field: string): MergeResult | undefined {
  const keyFunction = stableKeyFunction(field, [...base, ...local, ...remote]);
  if (!keyFunction) return undefined;
  const baseMap = new Map(base.map((item) => [keyFunction(item), item]));
  const localMap = new Map(local.map((item) => [keyFunction(item), item]));
  const remoteMap = new Map(remote.map((item) => [keyFunction(item), item]));
  const orderedKeys = [...new Set([...remoteMap.keys(), ...localMap.keys(), ...baseMap.keys()])];
  const value: unknown[] = [];
  const conflicts: string[] = [];
  for (const key of orderedKeys) {
    const child = threeWayMerge(baseMap.get(key), localMap.get(key), remoteMap.get(key), `${field}[${key}]`);
    if (child.value !== undefined) value.push(child.value);
    conflicts.push(...child.conflicts);
  }
  return { value, conflicts };
}

function stableKeyFunction(field: string, items: unknown[]): ((value: unknown) => string) | undefined {
  if (!items.every((item) => item === undefined || isPlainObject(item))) return undefined;
  if (field.endsWith(".headers")) return (item) => String(asObject(item).name || "").toLowerCase();
  if (field.endsWith(".params")) return (item) => `${asObject(item).type}:${asObject(item).name}`;
  if (field.endsWith(".assertions")) return (item) => `${asObject(item).operator}:${asObject(item).expression}`;
  if (field.endsWith(".variables")) return (item) => String(asObject(item).name || "");
  return undefined;
}

async function readState(file: string): Promise<SyncState> {
  const content = await readOptional(file);
  if (!content) return { schemaVersion: 1, analyzerVersion: "0.1.0", workspaceFormatVersion: "1.0.0", entries: {} };
  return JSON.parse(content) as SyncState;
}

async function readOptional(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

async function atomicWrite(file: string, content: string, suffix: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${suffix}.tmp`);
  await fs.writeFile(temporary, content, "utf8");
  await fs.rename(temporary, file);
}

async function hashDirectory(directory: string): Promise<string> {
  const entries: Array<[string, string]> = [];
  const visit = async (current: string): Promise<void> => {
    let children;
    try {
      children = await fs.readdir(current, { withFileTypes: true });
    } catch (error: any) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
    children.sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      const childPath = path.join(current, child.name);
      if (child.isDirectory()) await visit(childPath);
      else if (child.isFile()) entries.push([slash(path.relative(directory, childPath)), hashText(await fs.readFile(childPath, "utf8"))]);
    }
  };
  await visit(directory);
  return hashCanonical(entries);
}

function hashCanonical(value: unknown): string { return hashText(canonical(value)); }
function hashText(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function stableJson(value: unknown): string { return `${JSON.stringify(JSON.parse(canonical(value)), null, 2)}\n`; }
function canonical(value: unknown): string {
  if (value === undefined) return '"__undefined__"';
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as any)[key])}`).join(",")}}`;
}
function isPlainObject(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function asObject(value: unknown): Record<string, unknown> { return isPlainObject(value) ? value : {}; }
function asArray(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function slash(value: string): string { return value.replace(/\\/g, "/"); }
function assertInside(root: string, target: string, label: string): void {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`SYNC_PATH_OUTSIDE_PROJECT: ${label}`);
}
