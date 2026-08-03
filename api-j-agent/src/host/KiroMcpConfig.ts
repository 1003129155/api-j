import { promises as fs } from "fs";
import * as path from "path";

export interface KiroServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  disabled?: boolean;
  autoApprove?: string[];
  disabledTools?: string[];
  [key: string]: unknown;
}

export interface KiroMcpDocument {
  mcpServers?: Record<string, KiroServerConfig>;
  [key: string]: unknown;
}

export interface KiroConfigUpdateResult {
  changed: boolean;
  backupPath?: string;
}

export function mergeApiJKiroConfig(existing: KiroMcpDocument, command: string, args: string[]): KiroMcpDocument {
  const servers = isObject(existing.mcpServers) ? existing.mcpServers as Record<string, KiroServerConfig> : {};
  const current = isObject(servers["api-j"]) ? servers["api-j"] : {};
  return {
    ...existing,
    mcpServers: {
      ...servers,
      "api-j": {
        ...current,
        command,
        args,
        disabled: false,
        autoApprove: ["analyze_spring_project", "plan_api_workspace_sync", "create_api_test"],
      },
    },
  };
}

export async function updateKiroMcpConfig(filePath: string, command: string, args: string[]): Promise<KiroConfigUpdateResult> {
  let original: string | undefined;
  try {
    original = await fs.readFile(filePath, "utf8");
  } catch (error: any) {
    if (error?.code !== "ENOENT") throw error;
  }

  let document: KiroMcpDocument = {};
  if (original !== undefined) {
    try {
      const parsed = JSON.parse(original);
      if (!isObject(parsed)) throw new Error("root must be an object");
      document = parsed as KiroMcpDocument;
    } catch {
      throw new Error("KIRO_MCP_CONFIG_INVALID: existing mcp.json is not valid JSON; no changes were made");
    }
  }

  const merged = mergeApiJKiroConfig(document, command, args);
  const content = `${JSON.stringify(merged, null, 2)}\n`;
  if (original === content) return { changed: false };

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  let backupPath: string | undefined;
  if (original !== undefined) {
    backupPath = `${filePath}.api-j.${backupTimestamp()}.bak`;
    await fs.copyFile(filePath, backupPath);
  }
  const temporary = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
  try {
    await fs.writeFile(temporary, content, "utf8");
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
  return { changed: true, ...(backupPath && { backupPath }) };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function backupTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
