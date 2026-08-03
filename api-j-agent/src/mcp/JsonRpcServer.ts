import { createInterface } from "readline";
import { ApiJMcpService } from "./ApiJMcpService";

const CURRENT_PROTOCOL_VERSION = "2025-11-25";
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18", CURRENT_PROTOCOL_VERSION]);

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export class JsonRpcServer {
  private initialized = false;

  constructor(
    private readonly service: ApiJMcpService,
    private readonly write: (message: string) => void,
    private readonly log: (message: string) => void = () => undefined
  ) {}

  async receiveLine(line: string): Promise<void> {
    if (!line.trim()) return;
    let request: JsonRpcRequest;
    try {
      request = JSON.parse(line) as JsonRpcRequest;
      if (request.jsonrpc !== "2.0" || typeof request.method !== "string") throw new Error("invalid request");
    } catch {
      this.respond(null, undefined, { code: -32700, message: "Parse error" });
      return;
    }

    if (request.method === "notifications/initialized") {
      this.initialized = true;
      return;
    }
    if (request.method === "notifications/cancelled") return;
    if (request.id === undefined) return;

    try {
      const result = await this.handle(request);
      this.respond(request.id, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(message);
      this.respond(request.id, undefined, { code: -32603, message });
    }
  }

  private async handle(request: JsonRpcRequest): Promise<unknown> {
    if (request.method === "initialize") {
      const params = asObject(request.params);
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : CURRENT_PROTOCOL_VERSION;
      return {
        protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : CURRENT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "api-j", title: "api-J", version: "0.1.0" },
        instructions: "Analyze authorized Spring projects, preview API workspace changes, and apply only after explicit user confirmation.",
      };
    }
    if (request.method === "ping") return {};
    if (!this.initialized) throw new Error("MCP_NOT_INITIALIZED: initialize the server first");
    if (request.method === "tools/list") return { tools: this.service.listTools() };
    if (request.method === "tools/call") {
      const params = asObject(request.params);
      if (typeof params.name !== "string") throw new Error("MCP_INVALID_ARGUMENTS: tool name is required");
      try {
        const structuredContent = await this.service.callTool(params.name, params.arguments ?? {});
        return {
          content: [{ type: "text", text: JSON.stringify(structuredContent) }],
          structuredContent,
          isError: false,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.log(message);
        return { content: [{ type: "text", text: message }], isError: true };
      }
    }
    throw new Error(`MCP_METHOD_NOT_FOUND: ${request.method}`);
  }

  private respond(id: string | number | null, result?: unknown, error?: { code: number; message: string }): void {
    this.write(JSON.stringify(error
      ? { jsonrpc: "2.0", id, error }
      : { jsonrpc: "2.0", id, result }));
  }
}

export function runStdioServer(service = new ApiJMcpService()): void {
  const server = new JsonRpcServer(
    service,
    (message) => process.stdout.write(`${message}\n`),
    (message) => process.stderr.write(`[api-j] ${message}\n`)
  );
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on("line", (line) => { void server.receiveLine(line); });
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
