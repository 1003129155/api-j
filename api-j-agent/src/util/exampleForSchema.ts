/**
 * Generate a minimal example value from an OpenAPI schema object.
 * Shared by contract draft generation and workspace sync conversion.
 */
export interface OpenApiSchemaLike {
  type?: string;
  $ref?: string;
  example?: unknown;
  default?: unknown;
  enum?: unknown[];
  items?: OpenApiSchemaLike;
  properties?: Record<string, OpenApiSchemaLike>;
  minimum?: number;
  [key: string]: unknown;
}

export interface SchemaLookup {
  components?: { schemas?: Record<string, OpenApiSchemaLike | unknown> };
}

/**
 * Recursively build an example value for the given schema.
 *
 * @param schema - The schema node.
 * @param root - Document root for resolving $ref.
 * @param seen - Set of already-visited $ref names (cycle protection).
 * @param options - Control defaults for leaf types.
 */
export function exampleForSchema(
  schema: OpenApiSchemaLike | undefined,
  root: SchemaLookup,
  seen: Set<string> = new Set(),
  options: { numberDefault?: number; stringDefault?: string } = {}
): unknown {
  if (!schema) return {};
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.$ref) {
    const name = String(schema.$ref).split("/").pop()!;
    if (seen.has(name)) return {};
    return exampleForSchema(
      root.components?.schemas?.[name] as OpenApiSchemaLike | undefined,
      root,
      new Set([...seen, name]),
      options
    );
  }
  if (schema.type === "array") {
    return [exampleForSchema(schema.items, root, seen, options)];
  }
  if (schema.type === "object" || schema.properties) {
    return Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([name, child]) => [
        name,
        exampleForSchema(child, root, seen, options),
      ])
    );
  }
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if (schema.type === "integer" || schema.type === "number") {
    return schema.minimum ?? options.numberDefault ?? 0;
  }
  if (schema.type === "boolean") return false;
  return options.stringDefault ?? "";
}
