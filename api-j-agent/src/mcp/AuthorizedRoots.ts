import { promises as fs } from "fs";
import * as path from "path";

export interface AuthorizedRootEntry {
  path: string;
  authorizedAt: string;
  source: "vscode" | "kiro";
}

export interface AuthorizedRootsDocument {
  schemaVersion: 1;
  roots: AuthorizedRootEntry[];
}

export class AuthorizedRoots {
  constructor(readonly filePath: string) {}

  async list(): Promise<AuthorizedRootEntry[]> {
    let content: string;
    try {
      content = await fs.readFile(this.filePath, "utf8");
    } catch (error: any) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }

    let document: unknown;
    try {
      document = JSON.parse(content);
    } catch {
      throw new Error("MCP_AUTHORIZATION_FILE_INVALID: authorized-roots.json is not valid JSON");
    }
    if (!isAuthorizedRootsDocument(document)) {
      throw new Error("MCP_AUTHORIZATION_FILE_INVALID: authorized-roots.json has an invalid shape");
    }
    return document.roots;
  }

  async authorize(rootPath: string, source: AuthorizedRootEntry["source"]): Promise<void> {
    const root = await canonicalPath(rootPath);
    const roots = await this.list();
    if (!roots.some((entry) => samePath(entry.path, root))) {
      roots.push({ path: root, authorizedAt: new Date().toISOString(), source });
    }
    roots.sort((left, right) => normalizeForComparison(left.path).localeCompare(normalizeForComparison(right.path)));
    await atomicWriteJson(this.filePath, { schemaVersion: 1, roots });
  }

  async assertAuthorized(targetPath: string): Promise<string> {
    if (!path.isAbsolute(targetPath)) {
      throw new Error("MCP_PATH_MUST_BE_ABSOLUTE: path must be absolute");
    }
    const target = await canonicalPath(targetPath);
    for (const entry of await this.list()) {
      const root = await canonicalPath(entry.path);
      if (isInside(root, target)) return target;
    }
    throw new Error("MCP_PATH_NOT_AUTHORIZED: path is outside the IDE-authorized workspaces");
  }
}

export function defaultApiJHome(): string {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) throw new Error("MCP_LOCALAPPDATA_UNAVAILABLE: LOCALAPPDATA is not set");
  return path.join(localAppData, "api-J");
}

export function defaultAuthorizedRootsPath(): string {
  return process.env.API_J_AUTHORIZED_ROOTS || path.join(defaultApiJHome(), "authorized-roots.json");
}

async function canonicalPath(input: string): Promise<string> {
  const resolved = path.resolve(input);
  try {
    return await fs.realpath(resolved);
  } catch (error: any) {
    if (error?.code !== "ENOENT") throw error;
  }

  let ancestor = resolved;
  const missing: string[] = [];
  while (true) {
    try {
      const realAncestor = await fs.realpath(ancestor);
      return path.join(realAncestor, ...missing.reverse());
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
      const parent = path.dirname(ancestor);
      if (parent === ancestor) return resolved;
      missing.push(path.basename(ancestor));
      ancestor = parent;
    }
  }
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function samePath(left: string, right: string): boolean {
  return normalizeForComparison(left) === normalizeForComparison(right);
}

function normalizeForComparison(value: string): string {
  const normalized = path.normalize(value);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isAuthorizedRootsDocument(value: unknown): value is AuthorizedRootsDocument {
  if (!value || typeof value !== "object") return false;
  const document = value as Partial<AuthorizedRootsDocument>;
  return document.schemaVersion === 1
    && Array.isArray(document.roots)
    && document.roots.every((entry) => Boolean(entry)
      && typeof entry.path === "string"
      && typeof entry.authorizedAt === "string"
      && (entry.source === "vscode" || entry.source === "kiro"));
}

async function atomicWriteJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(temporary, file);
}
