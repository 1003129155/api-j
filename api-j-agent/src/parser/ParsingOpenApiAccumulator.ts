export class ParsingOpenApiAccumulator {
  readonly openapi: any = {
    openapi: "3.0.1",
    info: {
      title: "api-J",
      version: "1.0.0",
    },
    paths: {},
    components: {
      schemas: {},
    },
  };

  addPath(method: string, path: string, operation: unknown): void {
    this.openapi.paths[path] ??= {};
    this.openapi.paths[path][method] = operation;
  }

  addSchema(className: string, schema: unknown): void {
    this.openapi.components.schemas[className] = schema;
  }

  hasSchema(className: string): boolean {
    return Boolean(this.openapi.components.schemas[className]);
  }
}
