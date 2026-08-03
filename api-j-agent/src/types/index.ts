export interface ApiEndpoint {
  id: string;
  sourceKey: string;
  operationId: string;
  controllerClass: string;
  javaMethod: string;
  path: string;
  method: string;
  description?: string;
  parameters: ApiParameter[];
  responseType?: string;
  group: string;
  location: {
    filePath: string;
    line: number;
    character: number;
  };
  responses: Record<string, unknown>;
  schemas?: Record<string, unknown>;
  requestBody?: unknown;
  contextValue?: string;
}

export interface ApiParameter {
  name: string;
  parameterType: string;
  type: string;
  in?: "path" | "query" | "header" | "cookie";
  schema?: unknown;
  required: boolean;
  description?: string;
  object?: object;
}
