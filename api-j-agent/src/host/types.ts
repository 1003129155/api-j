export type IdeHostKind = "vscode" | "kiro";

export interface RuntimePaths {
  homeDirectory: string;
  runtimeDirectory: string;
  cliExecutable: string;
  authorizationFile: string;
  dataDirectory: string;
}

export interface IdeHostAdapter {
  readonly kind: IdeHostKind;
  activate(): Promise<void>;
  dispose(): void;
}
