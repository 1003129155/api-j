import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { updateKiroMcpConfig } from "./KiroMcpConfig";
import { IdeHostAdapter, RuntimePaths } from "./types";
import { currentUiText } from "../i18n/UiText";

export class KiroHostAdapter implements IdeHostAdapter {
  readonly kind = "kiro" as const;

  constructor(
    private readonly runtime: RuntimePaths,
    private readonly approval: { isApproved(): boolean; approve(): Thenable<void> | Promise<void> }
  ) {}

  async activate(): Promise<void> {
    const text = currentUiText(vscode.env.language);
    const configPath = path.join(os.homedir(), ".kiro", "settings", "mcp.json");
    const result = await updateKiroMcpConfig(
      configPath,
      this.runtime.cliExecutable,
      [
        "mcp",
        "--authorized-roots", this.runtime.authorizationFile,
        "--data-directory", this.runtime.dataDirectory,
      ]
    );
    vscode.window.showInformationMessage(result.changed ? text.kiroConnected : text.kiroUpToDate, text.ok);
  }

  dispose(): void {}
}
