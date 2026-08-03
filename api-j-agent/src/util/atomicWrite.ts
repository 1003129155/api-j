import { promises as fs } from "fs";
import * as path from "path";

/**
 * Write a file atomically: write to a temp file then rename.
 * This avoids partial reads if the process crashes mid-write.
 *
 * @param file - Absolute path to the destination file.
 * @param content - UTF-8 string content to write.
 * @param suffix - Optional suffix for the temp file name (for debugging).
 */
export async function atomicWrite(file: string, content: string, suffix?: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tempSuffix = suffix ? `.${suffix}.tmp` : `.${process.pid}.tmp`;
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}${tempSuffix}`);
  await fs.writeFile(temporary, content, "utf8");
  await fs.rename(temporary, file);
}

/**
 * Atomically write a JSON value with pretty-printing and trailing newline.
 */
export async function atomicWriteJson(file: string, value: unknown): Promise<void> {
  await atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}
