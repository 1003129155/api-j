import { promises as fs } from "fs";
import * as path from "path";
import { defaultApiJHome } from "../mcp/AuthorizedRoots";
import { RuntimePaths } from "./types";

export class RuntimeResourceManager {
  constructor(
    private readonly extensionPath: string,
    private readonly homeDirectory = defaultApiJHome(),
    private readonly _version = "development"
  ) {}

  get paths(): RuntimePaths {
    const runtimeDirectory = path.join(this.extensionPath, "resources", "runtime", "win32-x64");
    return {
      homeDirectory: this.homeDirectory,
      runtimeDirectory,
      cliExecutable: path.join(runtimeDirectory, "api-j-cli.exe"),
      authorizationFile: path.join(this.homeDirectory, "authorized-roots.json"),
      dataDirectory: path.join(this.homeDirectory, "data"),
    };
  }

  async release(): Promise<RuntimePaths> {
    const paths = this.paths;
    const stat = await fs.stat(paths.cliExecutable);
    if (!stat.isFile()) throw new Error(`CLI_ARTIFACT_MISSING: ${paths.cliExecutable}`);
    await fs.mkdir(paths.dataDirectory, { recursive: true });
    return paths;
  }
}
