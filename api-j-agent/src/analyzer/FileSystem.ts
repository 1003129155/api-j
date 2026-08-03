import { promises as fs } from "fs";
import * as path from "path";

export interface AnalyzerFileSystem {
  findJavaFiles(rootPath: string, excludeDirectories: readonly string[]): Promise<string[]>;
  readTextFile(filePath: string): Promise<string>;
}

export class NodeAnalyzerFileSystem implements AnalyzerFileSystem {
  async findJavaFiles(rootPath: string, excludeDirectories: readonly string[]): Promise<string[]> {
    const excluded = new Set(excludeDirectories.map((name) => name.toLowerCase()));
    const files: string[] = [];

    const visit = async (directory: string): Promise<void> => {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      entries.sort((left, right) => left.name.localeCompare(right.name));

      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (!excluded.has(entry.name.toLowerCase())) {
            await visit(entryPath);
          }
        } else if (entry.isFile() && entry.name.endsWith(".java")) {
          files.push(entryPath);
        }
      }
    };

    await visit(rootPath);
    return files;
  }

  readTextFile(filePath: string): Promise<string> {
    return fs.readFile(filePath, "utf8");
  }
}
