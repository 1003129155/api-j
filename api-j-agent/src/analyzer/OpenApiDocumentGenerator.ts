import { ApiProjectModel } from "./types";

export interface OpenApiDocument {
  openapi: "3.0.1";
  info: {
    title: string;
    version: string;
  };
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, unknown>;
  };
}

export function generateOpenApiDocument(project: ApiProjectModel): OpenApiDocument {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const operation of project.operations) {
    paths[operation.path] ??= {};
    paths[operation.path][operation.httpMethod.toLowerCase()] = compactObject({
      operationId: operation.operationId,
      summary: operation.summary,
      parameters: operation.parameters,
      requestBody: operation.requestBody,
      responses: operation.responses,
      "x-source-key": operation.sourceKey,
      "x-source-location": operation.sourceLocation,
    });
  }

  return {
    openapi: "3.0.1",
    info: {
      title: "api-J",
      version: "1.0.0",
    },
    paths: stableRecord(paths),
    components: {
      schemas: stableRecord(project.schemas),
    },
  };
}

export function serializeOpenApiDocument(project: ApiProjectModel): string {
  return `${JSON.stringify(generateOpenApiDocument(project), null, 2)}\n`;
}

function compactObject(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function stableRecord<T>(value: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
}
