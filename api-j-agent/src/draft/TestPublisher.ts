import { promises as fs } from "fs";
import * as path from "path";
import { stringifyYaml } from "../sync/OpenCollectionConverter";
import { canonicalTestRecordDirectory, legacyTestRecordDirectories } from "../workspace/ProjectLayout";
import { validateStoredDraft } from "./TestDraftStore";
import { DraftAssertion, TestDraft } from "./types";
import { defaultAssertionDescription } from "../i18n/Locale";

export async function findTestRecord(collectionPath: string, testId: string): Promise<string> {
  assertTestId(testId);
  const name = `${testId}.json`;
  const candidates = [path.join(await canonicalTestRecordDirectory(collectionPath), name), ...(await legacyTestRecordDirectories(collectionPath)).map((directory) => path.join(directory, name))];
  for (const candidate of candidates) {
    try { if ((await fs.stat(candidate)).isFile()) return candidate; }
    catch (error: any) { if (error?.code !== "ENOENT") throw error; }
  }
  throw new Error("API_TEST_NOT_FOUND: test does not exist");
}

export async function publishTest(collectionPath: string, testId: string): Promise<{ relativeFile: string; test: TestDraft }> {
  const root = path.resolve(collectionPath);
  const recordFile = await findTestRecord(root, testId);
  const test = validateStoredDraft(JSON.parse(await fs.readFile(recordFile, "utf8")));
  if (test.status !== "staged") throw new Error("API_TEST_ALREADY_PUBLISHED: ready tests cannot be changed");
  const relativeFile = path.posix.join("requests", "ai", `${safeFileName(test.source.operationId || test.request.name)}-${test.draftId.slice(0, 8)}.yml`);
  const requestFile = path.join(root, ...relativeFile.split("/"));
  try { await fs.access(requestFile); throw new Error("API_TEST_PUBLISH_CONFLICT: request file already exists"); }
  catch (error: any) { if (error?.code !== "ENOENT") throw error; }
  const published: TestDraft = { ...test, status: "ready", publishedAt: new Date().toISOString(), publishedFile: relativeFile };
  const temporaryRequest = await writeTemporary(requestFile, stringifyYaml(compileTest(test)));
  try {
    await fs.rename(temporaryRequest, requestFile);
    await atomicReplace(recordFile, `${JSON.stringify(published, null, 2)}\n`);
  } catch (error) {
    await fs.rm(temporaryRequest, { force: true }).catch(() => undefined);
    await fs.rm(requestFile, { force: true }).catch(() => undefined);
    throw error;
  }
  return { relativeFile, test: published };
}

export function compileTest(test: TestDraft): Record<string, unknown> {
  const runtimeAssertions: Array<Record<string, unknown>> = [];
  const schemaScripts: string[] = [];
  for (const assertion of test.request.assertions) compileAssertion(assertion, test.locale, runtimeAssertions, schemaScripts);
  const http = {
    method: test.request.method,
    url: test.request.url,
    ...(test.request.headers?.length && { headers: test.request.headers }),
    ...(test.request.params?.length && { params: test.request.params }),
    ...(test.request.body && { body: test.request.body.mode === "json" ? { mode: "json", json: `${JSON.stringify(test.request.body.value, null, 2)}\n` } : { mode: "text", text: test.request.body.value } }),
  };
  const runtime = {
    ...(runtimeAssertions.length && { assertions: runtimeAssertions }),
    ...(schemaScripts.length && { scripts: [{ type: "tests", code: schemaScripts.join("\n\n") }] }),
  };
  return {
    info: { name: test.request.name, type: "http", seq: 1 },
    http,
    ...(Object.keys(runtime).length && { runtime }),
    extensions: { "api-j": { testId: test.draftId, source: "ai", locale: test.locale, generatedAt: test.generatedAt, generatedAssertions: test.request.assertions } },
  };
}

function compileAssertion(assertion: DraftAssertion, locale: TestDraft["locale"], native: Array<Record<string, unknown>>, scripts: string[]): void {
  const description = assertion.description || defaultAssertionDescription(locale, assertion.kind);
  if (assertion.kind === "status") native.push({ expression: "res.status", operator: "eq", value: String(assertion.status), description });
  else if (assertion.kind === "required") for (const responsePath of assertion.paths) native.push({ expression: `res.body.${responsePath}`, operator: "isDefined", description });
  else if (assertion.kind === "boundary") native.push({ expression: `res.body.${assertion.path}`, operator: assertion.operator, value: assertion.operator === "between" && Array.isArray(assertion.value) ? assertion.value.join(",") : scalarString(assertion.value), description });
  else if (assertion.kind === "auth-failure") native.push({ expression: "res.status", operator: assertion.statuses.length === 1 ? "eq" : "in", value: assertion.statuses.join(","), description });
  else if (assertion.kind === "schema") scripts.push(`test(${JSON.stringify(description)}, () => {\n  const schema = ${JSON.stringify(assertion.schema, null, 2)};\n  expect(res.getBody()).to.have.jsonSchema(schema);\n});`);
}

function safeFileName(value: string): string { return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "request"; }
function scalarString(value: unknown): string { return typeof value === "string" ? value : JSON.stringify(value); }
function assertTestId(value: string): void { if (!/^[a-f0-9-]{16,64}$/i.test(value)) throw new Error("API_TEST_ID_INVALID: testId is invalid"); }

async function writeTemporary(file: string, content: string): Promise<string> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  await fs.writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
  return temporary;
}

async function atomicReplace(file: string, content: string): Promise<void> {
  const temporary = await writeTemporary(file, content);
  try { await fs.rename(temporary, file); }
  catch (error) { await fs.rm(temporary, { force: true }).catch(() => undefined); throw error; }
}
