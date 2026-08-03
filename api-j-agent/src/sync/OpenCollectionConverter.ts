import * as YAML from "yaml";
import { OpenApiDocumentInput, OpenApiOperation, OpenCollectionRequestModel } from "./types";

const HTTP_METHODS = new Set(["delete", "get", "head", "options", "patch", "post", "put", "trace"]);

export interface ConvertedRequest {
  sourceKey: string;
  operationId: string;
  relativeFile: string;
  model: OpenCollectionRequestModel;
  content: string;
}

export function convertOpenApi(openApi: OpenApiDocumentInput): ConvertedRequest[] {
  const requests: ConvertedRequest[] = [];

  for (const apiPath of Object.keys(openApi.paths).sort()) {
    const pathItem = openApi.paths[apiPath];
    for (const method of Object.keys(pathItem).filter((name) => HTTP_METHODS.has(name.toLowerCase())).sort()) {
      const operation = pathItem[method];
      const sourceKey = operation["x-source-key"];
      const operationId = operation.operationId;
      if (!sourceKey || !operationId) {
        continue;
      }
      const model = createRequestModel(openApi, apiPath, method, operation, stableSequence(operationId));
      const relativeFile = `requests/${safeFileName(operationId)}.yml`;
      requests.push({ sourceKey, operationId, relativeFile, model, content: stringifyYaml(model) });
    }
  }
  return requests;
}

export function createCollectionYaml(name: string): string {
  return stringifyYaml({
    opencollection: "1.0.0",
    info: { name },
    bundled: false,
    extensions: {
      "api-j": { schemaVersion: 1 },
    },
  });
}

export function createEnvironmentYaml(baseUrl: string): string {
  return stringifyYaml({
    name: "Local",
    variables: [{ name: "baseUrl", value: baseUrl }],
  });
}

export function stringifyYaml(value: unknown): string {
  const yaml = YAML.stringify(value, {
    lineWidth: 0,
    indent: 2,
    minContentWidth: 0,
    defaultStringType: "PLAIN",
  });
  const blockKeys = new Set(["info", "http", "runtime", "settings", "extensions"]);
  const output: string[] = [];
  for (const [index, line] of yaml.split("\n").entries()) {
    const key = line.startsWith(" ") ? "" : line.split(":", 1)[0];
    if (index > 0 && blockKeys.has(key) && output.at(-1)?.trim()) {
      output.push("");
    }
    output.push(line);
  }
  return output.join("\n");
}

export function parseYaml<T = any>(content: string): T {
  return YAML.parse(content) as T;
}

function createRequestModel(
  openApi: OpenApiDocumentInput,
  apiPath: string,
  method: string,
  operation: OpenApiOperation,
  sequence: number
): OpenCollectionRequestModel {
  const headers = operation.parameters
    ?.filter((parameter) => parameter.in === "header")
    .map((parameter) => ({
      name: parameter.name,
      value: "",
      ...(parameter.description && { description: parameter.description }),
      ...(parameter.required === false && { disabled: true }),
    }));
  const params = operation.parameters
    ?.filter((parameter) => parameter.in === "path" || parameter.in === "query")
    .map((parameter) => ({
      name: parameter.name,
      value: "",
      type: parameter.in,
      ...(parameter.description && { description: parameter.description }),
      ...(parameter.required === false && { disabled: true }),
    }));
  const body = createBody(openApi, operation.requestBody);
  const http: Record<string, unknown> = {
    method: method.toUpperCase(),
    url: `{{baseUrl}}${apiPath}`,
    ...(headers?.length && { headers }),
    ...(params?.length && { params }),
    ...(body && { body }),
  };

  return {
    info: {
      name: operation.summary || operation.operationId || `${method.toUpperCase()} ${apiPath}`,
      type: "http",
      seq: sequence,
      ...(operation.description && operation.description !== operation.summary && { description: operation.description }),
    },
    http,
    extensions: {
      "api-j": {
        sourceKey: operation["x-source-key"]!,
        operationId: operation.operationId!,
        status: "active",
        ...(operation["x-source-location"] && { sourceLocation: operation["x-source-location"] }),
      },
    },
  };
}

function createBody(openApi: OpenApiDocumentInput, requestBody: any): Record<string, unknown> | undefined {
  if (!requestBody?.content) return undefined;
  const mediaType = requestBody.content["application/json"]
    ? "application/json"
    : Object.keys(requestBody.content).sort()[0];
  if (!mediaType) return undefined;
  const schema = requestBody.content[mediaType]?.schema;
  if (mediaType === "application/json") {
    return { mode: "json", json: `${JSON.stringify(exampleForSchema(schema, openApi, new Set()), null, 2)}\n` };
  }
  return { mode: "text", text: "" };
}

function exampleForSchema(schema: any, openApi: OpenApiDocumentInput, seen: Set<string>): unknown {
  if (!schema) return {};
  if (schema.example !== undefined) return schema.example;
  if (schema.$ref) {
    const name = String(schema.$ref).split("/").pop()!;
    if (seen.has(name)) return {};
    return exampleForSchema(openApi.components?.schemas?.[name], openApi, new Set([...seen, name]));
  }
  if (schema.type === "array") return [exampleForSchema(schema.items, openApi, seen)];
  if (schema.type === "object" || schema.properties) {
    return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, property]) => [name, exampleForSchema(property, openApi, seen)]));
  }
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return false;
  return "";
}

function safeFileName(value: string): string {
  const safe = value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return safe || "request";
}

function stableSequence(operationId: string): number {
  let hash = 2166136261;
  for (const character of operationId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0) % 2147483646 + 1;
}
