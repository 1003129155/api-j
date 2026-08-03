import { OpenApiDocumentInput, OpenApiOperation } from "../sync/types";
import { CreateTestDraftInput, DraftAssertion } from "./types";

export interface ContractDraftOptions {
  name?: string;
  parameterValues?: Record<string, string>;
}

export function createContractDraftInput(
  openApi: OpenApiDocumentInput,
  operationId: string,
  options: ContractDraftOptions = {}
): CreateTestDraftInput {
  const located = findOperation(openApi, operationId);
  if (!located) throw new Error(`MCP_OPERATION_NOT_FOUND: ${operationId}`);
  const { apiPath, method, operation } = located;
  const response = successfulResponse(operation);
  const responseSchema = responseSchemaOf(response);
  const draftSchema = responseSchema ? ensureResponseRequired(dereferenceSchema(responseSchema, openApi, new Set())) : undefined;
  const parameters = (operation.parameters ?? []).filter((item) => item.in === "path" || item.in === "query");
  const parameterValues = Object.fromEntries(parameters.map((parameter) => [
    parameter.name,
    options.parameterValues?.[parameter.name] ?? sampleText(parameter.schema),
  ]));
  const assertions: DraftAssertion[] = [{ kind: "status", status: successfulStatus(operation) }];
  if (draftSchema && Object.keys(draftSchema).length) assertions.push({ kind: "schema", schema: draftSchema });
  const required = rootRequiredPaths(draftSchema);
  if (required.length) assertions.push({ kind: "required", paths: required });
  const boundary = responseBoundary(draftSchema, parameterValues);
  if (boundary) assertions.push(boundary);

  const headers = (operation.parameters ?? [])
    .filter((item) => item.in === "header")
    .map((parameter) => ({
      name: parameter.name,
      value: sensitiveName(parameter.name) ? `{{${safeVariableName(parameter.name)}}}` : sampleText(parameter.schema),
      ...(parameter.required === false && { disabled: true }),
    }));
  const params = parameters.map((parameter) => ({
    name: parameter.name,
    value: parameterValues[parameter.name],
    type: parameter.in as "path" | "query",
    ...(parameter.required === false && { disabled: true }),
  }));
  const body = requestBodyExample(openApi, operation.requestBody);

  return {
    source: { operationId },
    request: {
      name: options.name || operation.summary || operationId,
      method: method.toUpperCase(),
      url: `{{baseUrl}}${apiPath}`,
      ...(headers.length && { headers }),
      ...(params.length && { params }),
      ...(body && { body }),
      assertions,
    },
  };
}

function findOperation(openApi: OpenApiDocumentInput, operationId: string): { apiPath: string; method: string; operation: OpenApiOperation } | undefined {
  for (const [apiPath, pathItem] of Object.entries(openApi.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (operation?.operationId === operationId) return { apiPath, method, operation };
    }
  }
  return undefined;
}

function successfulStatus(operation: OpenApiOperation): number {
  const candidate = Object.keys(operation.responses ?? {}).filter((key) => /^2\d\d$/.test(key)).sort()[0];
  return candidate ? Number(candidate) : 200;
}

function successfulResponse(operation: OpenApiOperation): any {
  const responses = operation.responses ?? {};
  return responses[String(successfulStatus(operation))] ?? responses.default;
}

function responseSchemaOf(response: any): any {
  if (!response?.content) return undefined;
  const mediaType = response.content["application/json"] ? "application/json" : Object.keys(response.content).sort()[0];
  return mediaType ? response.content[mediaType]?.schema : undefined;
}

function dereferenceSchema(schema: any, openApi: OpenApiDocumentInput, seen: Set<string>): Record<string, unknown> {
  if (!schema || typeof schema !== "object") return {};
  if (schema.$ref) {
    const name = String(schema.$ref).split("/").pop()!;
    if (seen.has(name)) return {};
    return dereferenceSchema(openApi.components?.schemas?.[name], openApi, new Set([...seen, name]));
  }
  const result: Record<string, unknown> = {};
  for (const key of ["type", "enum", "const", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "minItems", "maxItems", "title", "description", "default", "examples"] as const) {
    if (schema[key] !== undefined) result[key] = schema[key];
  }
  if (Array.isArray(schema.required)) result.required = schema.required.filter((item: unknown) => typeof item === "string");
  if (schema.properties && typeof schema.properties === "object") {
    result.properties = Object.fromEntries(Object.entries(schema.properties).map(([name, child]) => [name, dereferenceSchema(child, openApi, seen)]));
    if (!result.type) result.type = "object";
  }
  if (schema.items) result.items = dereferenceSchema(schema.items, openApi, seen);
  if (schema.additionalProperties !== undefined) {
    result.additionalProperties = typeof schema.additionalProperties === "boolean"
      ? schema.additionalProperties
      : dereferenceSchema(schema.additionalProperties, openApi, seen);
  }
  return result;
}

function rootRequiredPaths(schema: Record<string, unknown> | undefined): string[] {
  if (!schema || !Array.isArray(schema.required)) return [];
  return schema.required.filter((item): item is string => typeof item === "string" && /^[A-Za-z_$][\w$]*$/.test(item));
}

function ensureResponseRequired(schema: Record<string, unknown>): Record<string, unknown> {
  if (schema.type === "object" && schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.required)) {
    return { ...schema, required: Object.keys(schema.properties as Record<string, unknown>) };
  }
  return schema;
}

function responseBoundary(schema: Record<string, unknown> | undefined, parameterValues: Record<string, string>): DraftAssertion | undefined {
  if (!schema?.properties || typeof schema.properties !== "object") return undefined;
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  for (const [name, textValue] of Object.entries(parameterValues)) {
    const property = properties[name];
    if (!property) continue;
    const value = property.type === "integer" || property.type === "number" ? Number(textValue) : textValue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    return { kind: "boundary", path: name, operator: "eq", value };
  }
  for (const [name, property] of Object.entries(properties)) {
    if (typeof property.minimum === "number" && typeof property.maximum === "number") return { kind: "boundary", path: name, operator: "between", value: [property.minimum, property.maximum] };
    if (typeof property.minimum === "number") return { kind: "boundary", path: name, operator: "gte", value: property.minimum };
    if (typeof property.maximum === "number") return { kind: "boundary", path: name, operator: "lte", value: property.maximum };
  }
  return undefined;
}

function requestBodyExample(openApi: OpenApiDocumentInput, requestBody: any): { mode: "json" | "text"; value: unknown } | undefined {
  if (!requestBody?.content) return undefined;
  if (requestBody.content["application/json"]) {
    return { mode: "json", value: exampleForSchema(requestBody.content["application/json"].schema, openApi, new Set()) };
  }
  const mediaType = Object.keys(requestBody.content).sort()[0];
  return mediaType ? { mode: "text", value: "" } : undefined;
}

function exampleForSchema(schema: any, openApi: OpenApiDocumentInput, seen: Set<string>): unknown {
  if (!schema) return {};
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.$ref) {
    const name = String(schema.$ref).split("/").pop()!;
    if (seen.has(name)) return {};
    return exampleForSchema(openApi.components?.schemas?.[name], openApi, new Set([...seen, name]));
  }
  if (schema.type === "array") return [exampleForSchema(schema.items, openApi, seen)];
  if (schema.type === "object" || schema.properties) return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, child]) => [name, exampleForSchema(child, openApi, seen)]));
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if (schema.type === "integer" || schema.type === "number") return schema.minimum ?? 1;
  if (schema.type === "boolean") return false;
  return "test";
}

function sampleText(schema: any): string {
  if (schema?.example !== undefined) return String(schema.example);
  if (schema?.default !== undefined) return String(schema.default);
  if (Array.isArray(schema?.enum) && schema.enum.length) return String(schema.enum[0]);
  if (schema?.type === "integer" || schema?.type === "number") return String(schema.minimum ?? 1);
  if (schema?.type === "boolean") return "false";
  return "test";
}

function sensitiveName(value: string): boolean { return /authorization|cookie|token|secret|password|api[-_]?key/i.test(value); }
function safeVariableName(value: string): string { return value.replace(/[^A-Za-z0-9]+(.)/g, (_match, next: string) => next.toUpperCase()).replace(/^[^A-Za-z]+/, "") || "secret"; }
