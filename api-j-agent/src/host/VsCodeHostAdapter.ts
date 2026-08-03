import * as vscode from "vscode";
import { RuntimePaths, IdeHostAdapter } from "./types";
import { currentUiText } from "../i18n/UiText";

export class VsCodeHostAdapter implements IdeHostAdapter {
  readonly kind = "vscode" as const;
  private registration?: vscode.Disposable;

  constructor(private readonly runtime: RuntimePaths) {}

  async activate(): Promise<void> {
    const register = (vscode.lm as any)?.registerMcpServerDefinitionProvider;
    if (typeof register !== "function") {
      throw new Error(currentUiText(vscode.env.language).vscodeMcpUnsupported);
    }
    const provider: vscode.McpServerDefinitionProvider<vscode.McpStdioServerDefinition> = {
      provideMcpServerDefinitions: () => [this.createDefinition()],
      resolveMcpServerDefinition: (definition) => definition,
    };
    this.registration = register("api-j", provider);
  }

  dispose(): void {
    this.registration?.dispose();
  }

  private createDefinition(): vscode.McpStdioServerDefinition {
    const definition = new vscode.McpStdioServerDefinition(
      "api-J",
      this.runtime.cliExecutable,
      mcpArguments(this.runtime),
      {},
      "0.1.0"
    );
    definition.cwd = vscode.Uri.file(this.runtime.runtimeDirectory);
    return definition;
  }
}

function mcpArguments(runtime: RuntimePaths): string[] {
  return [
    "mcp",
    "--authorized-roots", runtime.authorizationFile,
    "--data-directory", runtime.dataDirectory,
  ];
}
