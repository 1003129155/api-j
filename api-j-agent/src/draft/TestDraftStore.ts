import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { CreateTestDraftInput, DraftAssertion, DraftKeyValue, DraftRequest, TestDraft } from "./types";
import { canonicalTestRecordDirectory, legacyTestRecordDirectories } from "../workspace/ProjectLayout";
import { readCollectionLocale } from "../workspace/ProjectLayout";
import { parseLocale } from "../i18n/Locale";

const METHODS = new Set(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]);
const BOUNDARY_OPERATORS = new Set(["eq", "neq", "gt", "gte", "lt", "lte", "between"]);
const SENSITIVE_NAME = /authorization|cookie|token|secret|password|api[-_]?key/i;
const SCHEMA_KEYS = new Set(["$schema", "type", "properties", "required", "items", "enum", "const", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "minItems", "maxItems", "additionalProperties", "title", "description", "default", "examples"]);
const SCHEMA_TYPES = new Set(["null", "boolean", "object", "array", "number", "integer", "string"]);

export class TestDraftStore {
  async create(collectionPath: string, value: unknown): Promise<TestDraft> {
    const input = validateCreateInput(value);
    const locale = await readCollectionLocale(collectionPath);
    const draft: TestDraft = {
      schemaVersion: 1,
      draftId: randomUUID(),
      status: "staged",
      locale,
      source: {
        kind: "ai",
        ...(input.source?.analysisId && { analysisId: input.source.analysisId }),
        ...(input.source?.operationId && { operationId: input.source.operationId }),
      },
      generatedAt: new Date().toISOString(),
      request: input.request,
    };
    const file = path.join(await canonicalTestRecordDirectory(collectionPath), `${draft.draftId}.json`);
    await atomicWrite(file, `${JSON.stringify(draft, null, 2)}\n`);
    return draft;
  }

  async list(collectionPath: string): Promise<TestDraft[]> {
    const directories = [await canonicalTestRecordDirectory(collectionPath), ...await legacyTestRecordDirectories(collectionPath)];
    const files = new Map<string, string>();
    for (const directory of directories) {
      let names: string[] = [];
      try { names = await fs.readdir(directory); }
      catch (error: any) { if (error?.code !== "ENOENT") throw error; }
      for (const name of names.filter((item) => /^[a-f0-9-]+\.json$/i.test(item)).sort()) if (!files.has(name)) files.set(name, path.join(directory, name));
    }
    const drafts: TestDraft[] = [];
    for (const [name, file] of files) {
      try {
        const parsed = JSON.parse(await fs.readFile(file, "utf8"));
        drafts.push(validateStoredDraft(parsed));
      } catch (error: any) {
        throw new Error(`TEST_DRAFT_INVALID: ${name}: ${error?.message || String(error)}`);
      }
    }
    return drafts.sort((left, right) => right.generatedAt.localeCompare(left.generatedAt));
  }
}

export function validateCreateInput(value: unknown): CreateTestDraftInput {
  const input = object(value, "draft");
  exactKeys(input, ["source", "request"], "draft");
  const sourceValue = input.source === undefined ? undefined : object(input.source, "draft.source");
  if (sourceValue) exactKeys(sourceValue, ["analysisId", "operationId"], "draft.source");
  const source = sourceValue ? {
    ...(optionalText(sourceValue.analysisId, "draft.source.analysisId") && { analysisId: String(sourceValue.analysisId).trim() }),
    ...(optionalText(sourceValue.operationId, "draft.source.operationId") && { operationId: String(sourceValue.operationId).trim() }),
  } : undefined;
  return { ...(source && { source }), request: validateRequest(input.request) };
}

export function validateStoredDraft(value: unknown): TestDraft {
  const draft = object(value, "draft");
  exactKeys(draft, ["schemaVersion", "draftId", "status", "locale", "source", "generatedAt", "request", "publishedAt", "publishedFile", "approvedAt", "approvedFile"], "draft");
  if (draft.schemaVersion !== 1) fail("draft.schemaVersion must be 1");
  const draftId = text(draft.draftId, "draft.draftId");
  if (!/^[a-f0-9-]{16,64}$/i.test(draftId)) fail("draft.draftId is invalid");
  if (!["staged", "ready", "draft", "approved"].includes(String(draft.status))) fail("draft.status is invalid");
  const status = draft.status === "approved" ? "ready" : draft.status === "draft" ? "staged" : draft.status as "staged" | "ready";
  const source = object(draft.source, "draft.source");
  exactKeys(source, ["kind", "analysisId", "operationId"], "draft.source");
  if (source.kind !== "ai") fail("draft.source.kind must be ai");
  const generatedAt = isoDate(draft.generatedAt, "draft.generatedAt");
  const result: TestDraft = {
    schemaVersion: 1,
    draftId,
    status,
    locale: parseLocale(draft.locale),
    source: {
      kind: "ai",
      ...(optionalText(source.analysisId, "draft.source.analysisId") && { analysisId: String(source.analysisId).trim() }),
      ...(optionalText(source.operationId, "draft.source.operationId") && { operationId: String(source.operationId).trim() }),
    },
    generatedAt,
    request: validateRequest(draft.request),
  };
  if (status === "ready") {
    result.publishedAt = isoDate(draft.publishedAt ?? draft.approvedAt, "draft.publishedAt");
    result.publishedFile = text(draft.publishedFile ?? draft.approvedFile, "draft.publishedFile");
  } else if (draft.publishedAt !== undefined || draft.publishedFile !== undefined || draft.approvedAt !== undefined || draft.approvedFile !== undefined) {
    fail("staged test cannot contain publication metadata");
  }
  return result;
}

function validateRequest(value: unknown): DraftRequest {
  const request = object(value, "draft.request");
  exactKeys(request, ["name", "method", "url", "headers", "params", "body", "assertions"], "draft.request");
  const name = text(request.name, "draft.request.name");
  const method = text(request.method, "draft.request.method").toUpperCase();
  if (!METHODS.has(method)) fail("draft.request.method is unsupported");
  const url = text(request.url, "draft.request.url");
  if (!/^(https?:\/\/|\{\{[^{}]+\}\})/i.test(url)) fail("draft.request.url must use HTTP(S) or a variable base URL");
  const headers = request.headers === undefined ? undefined : keyValues(request.headers, "draft.request.headers", true);
  const params = request.params === undefined ? undefined : array(request.params, "draft.request.params").map((item, index) => {
    const parameter = object(item, `draft.request.params[${index}]`);
    exactKeys(parameter, ["name", "value", "disabled", "type"], `draft.request.params[${index}]`);
    const result = validateKeyValue(parameter, `draft.request.params[${index}]`, true);
    if (parameter.type !== "path" && parameter.type !== "query") fail(`draft.request.params[${index}].type is invalid`);
    return { ...result, type: parameter.type as "path" | "query" };
  });
  const body = request.body === undefined ? undefined : validateBody(request.body);
  const assertions = array(request.assertions, "draft.request.assertions").map(validateAssertion);
  if (!assertions.length) fail("draft.request.assertions must not be empty");
  return { name, method, url, ...(headers?.length && { headers }), ...(params?.length && { params }), ...(body && { body }), assertions };
}

function validateAssertion(value: unknown, index: number): DraftAssertion {
  const name = `draft.request.assertions[${index}]`;
  const assertion = object(value, name);
  const kind = text(assertion.kind, `${name}.kind`);
  const description = optionalText(assertion.description, `${name}.description`) ? String(assertion.description).trim() : undefined;
  if (kind === "status") {
    exactKeys(assertion, ["kind", "status", "description"], name);
    return { kind, status: statusCode(assertion.status, `${name}.status`), ...(description && { description }) };
  }
  if (kind === "schema") {
    exactKeys(assertion, ["kind", "schema", "description"], name);
    const schema = object(assertion.schema, `${name}.schema`);
    if (!Object.keys(schema).length) fail(`${name}.schema must not be empty`);
    if ("$schema" in schema && schema.$schema !== "http://json-schema.org/draft-07/schema#" && schema.$schema !== "http://json-schema.org/draft-07/schema") {
      fail(`${name}.schema only supports JSON Schema Draft-07`);
    }
    validateSchemaSubset(schema, `${name}.schema`);
    return { kind, schema, ...(description && { description }) };
  }
  if (kind === "required") {
    exactKeys(assertion, ["kind", "paths", "description"], name);
    const paths = stringArray(assertion.paths, `${name}.paths`);
    if (!paths.length || paths.some((item) => !validJsonPath(item))) fail(`${name}.paths must contain safe response paths`);
    return { kind, paths, ...(description && { description }) };
  }
  if (kind === "boundary") {
    exactKeys(assertion, ["kind", "path", "operator", "value", "description"], name);
    const responsePath = text(assertion.path, `${name}.path`);
    if (!validJsonPath(responsePath)) fail(`${name}.path is invalid`);
    const operator = text(assertion.operator, `${name}.operator`);
    if (!BOUNDARY_OPERATORS.has(operator)) fail(`${name}.operator is invalid`);
    if (assertion.value === undefined) fail(`${name}.value is required`);
    if (operator === "between" && (!Array.isArray(assertion.value) || assertion.value.length !== 2)) fail(`${name}.value must contain two bounds`);
    return { kind, path: responsePath, operator: operator as any, value: assertion.value, ...(description && { description }) };
  }
  if (kind === "auth-failure") {
    exactKeys(assertion, ["kind", "statuses", "description"], name);
    const statuses = array(assertion.statuses, `${name}.statuses`).map((item, statusIndex) => statusCode(item, `${name}.statuses[${statusIndex}]`));
    if (!statuses.length || statuses.some((item) => item !== 401 && item !== 403)) fail(`${name}.statuses may only contain 401 and 403`);
    return { kind, statuses: [...new Set(statuses)], ...(description && { description }) };
  }
  fail(`${name}.kind is invalid`);
}

function validateBody(value: unknown): DraftRequest["body"] {
  const body = object(value, "draft.request.body");
  exactKeys(body, ["mode", "value"], "draft.request.body");
  if (body.mode !== "json" && body.mode !== "text") fail("draft.request.body.mode is invalid");
  if (body.value === undefined) fail("draft.request.body.value is required");
  if (body.mode === "text" && typeof body.value !== "string") fail("draft.request.body.value must be a string in text mode");
  return { mode: body.mode, value: body.value };
}

function keyValues(value: unknown, name: string, protectSecrets: boolean): DraftKeyValue[] {
  return array(value, name).map((item, index) => {
    const entry = object(item, `${name}[${index}]`);
    exactKeys(entry, ["name", "value", "disabled"], `${name}[${index}]`);
    return validateKeyValue(entry, `${name}[${index}]`, protectSecrets);
  });
}

function validateKeyValue(value: Record<string, unknown>, name: string, protectSecrets: boolean): DraftKeyValue {
  const key = text(value.name, `${name}.name`);
  const entryValue = typeof value.value === "string" ? value.value : fail(`${name}.value must be a string`);
  if (protectSecrets && SENSITIVE_NAME.test(key) && entryValue && !/^\{\{[^{}]+\}\}$/.test(entryValue.trim())) {
    fail(`${name}.value must use a variable reference for sensitive fields`);
  }
  if (value.disabled !== undefined && typeof value.disabled !== "boolean") fail(`${name}.disabled must be boolean`);
  return { name: key, value: entryValue, ...(value.disabled !== undefined && { disabled: value.disabled as boolean }) };
}

function validateSchemaSubset(schema: Record<string, unknown>, name: string): void {
  const unsupported = Object.keys(schema).find((key) => !SCHEMA_KEYS.has(key));
  if (unsupported) fail(`${name} contains unsupported JSON Schema keyword ${unsupported}`);
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.length || types.some((item) => typeof item !== "string" || !SCHEMA_TYPES.has(item))) fail(`${name}.type is invalid`);
  }
  if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some((item) => typeof item !== "string" || !item))) fail(`${name}.required is invalid`);
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.length)) fail(`${name}.enum must be a non-empty array`);
  for (const key of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems"] as const) {
    if (schema[key] !== undefined && (typeof schema[key] !== "number" || !Number.isFinite(schema[key] as number))) fail(`${name}.${key} must be a finite number`);
  }
  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== "string" || schema.pattern.length > 512) fail(`${name}.pattern is invalid`);
    try { new RegExp(schema.pattern); } catch { fail(`${name}.pattern is invalid`); }
  }
  if (schema.properties !== undefined) {
    const properties = object(schema.properties, `${name}.properties`);
    for (const [key, child] of Object.entries(properties)) validateSchemaSubset(object(child, `${name}.properties.${key}`), `${name}.properties.${key}`);
  }
  if (schema.items !== undefined) validateSchemaSubset(object(schema.items, `${name}.items`), `${name}.items`);
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== "boolean") {
    validateSchemaSubset(object(schema.additionalProperties, `${name}.additionalProperties`), `${name}.additionalProperties`);
  }
}

async function atomicWrite(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  await fs.writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
  await fs.rename(temporary, file);
}

function validJsonPath(value: string): boolean { return /^(?:[A-Za-z_$][\w$]*)(?:\.(?:[A-Za-z_$][\w$]*)|\[\d+\])*$/.test(value); }
function statusCode(value: unknown, name: string): number { if (!Number.isInteger(value) || Number(value) < 100 || Number(value) > 599) fail(`${name} must be an HTTP status code`); return Number(value); }
function stringArray(value: unknown, name: string): string[] { return array(value, name).map((item, index) => text(item, `${name}[${index}]`)); }
function array(value: unknown, name: string): unknown[] { if (!Array.isArray(value)) fail(`${name} must be an array`); return value; }
function object(value: unknown, name: string): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${name} must be an object`); return value as Record<string, unknown>; }
function text(value: unknown, name: string): string { if (typeof value !== "string" || !value.trim()) fail(`${name} must be a non-empty string`); return value.trim(); }
function optionalText(value: unknown, name: string): boolean { if (value === undefined) return false; text(value, name); return true; }
function isoDate(value: unknown, name: string): string { const result = text(value, name); if (Number.isNaN(Date.parse(result))) fail(`${name} must be an ISO timestamp`); return result; }
function exactKeys(value: Record<string, unknown>, allowed: string[], name: string): void { const extra = Object.keys(value).filter((key) => !allowed.includes(key)); if (extra.length) fail(`${name} contains unsupported field ${extra[0]}`); }
function fail(message: string): never { throw new Error(`TEST_DRAFT_INVALID: ${message}`); }
