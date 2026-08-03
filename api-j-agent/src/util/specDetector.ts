import { promises as fs } from "fs";
import * as path from "path";

/**
 * Well-known file names for existing OpenAPI/Swagger spec files.
 * Checked in priority order (OpenAPI 3 preferred over Swagger 2).
 */
const SPEC_CANDIDATES = [
  "openapi.json",
  "openapi.yaml",
  "openapi.yml",
  "swagger.json",
  "swagger.yaml",
  "swagger.yml",
  "api-docs.json",
  "api-docs.yaml",
  "api-docs.yml",
];

/**
 * Well-known directories where spec files are commonly placed.
 */
const SPEC_DIRECTORIES = [
  ".",           // project root
  "docs",
  "doc",
  "api",
  "src/main/resources",
  "src/main/resources/static",
];

export interface DetectedSpec {
  /** Absolute path to the spec file */
  filePath: string;
  /** Detected format */
  format: "json" | "yaml";
}

/**
 * Search a project root for an existing OpenAPI/Swagger spec file.
 * Returns the first match in priority order, or undefined if none found.
 *
 * This allows the sync pipeline to use a CI-generated spec instead of
 * running static analysis, when one is available.
 */
export async function detectExistingSpec(projectRoot: string): Promise<DetectedSpec | undefined> {
  for (const dir of SPEC_DIRECTORIES) {
    for (const candidate of SPEC_CANDIDATES) {
      const filePath = path.join(projectRoot, dir, candidate);
      try {
        const stat = await fs.stat(filePath);
        if (stat.isFile() && stat.size > 50) {
          // Quick sanity check: read first bytes to verify it looks like a spec
          const head = await fs.readFile(filePath, { encoding: "utf8", flag: "r" });
          const trimmed = head.slice(0, 200).trim();
          const looksLikeSpec = trimmed.includes('"openapi"') || trimmed.includes('"swagger"')
            || trimmed.includes("openapi:") || trimmed.includes("swagger:");
          if (looksLikeSpec) {
            const format = filePath.endsWith(".json") ? "json" : "yaml";
            return { filePath, format };
          }
        }
      } catch {
        // File doesn't exist or not readable — continue
      }
    }
  }
  return undefined;
}
