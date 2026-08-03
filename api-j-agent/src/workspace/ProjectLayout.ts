import { promises as fs } from "fs";
import * as path from "path";
import { DEFAULT_LOCALE, parseLocale, SupportedLocale } from "../i18n/Locale";

export interface ApiJProjectConfig {
  schemaVersion: 1;
  collectionPath: string;
  locale: SupportedLocale;
}

export async function readProjectConfig(projectRoot: string): Promise<ApiJProjectConfig | undefined> {
  try {
    const value = JSON.parse(await fs.readFile(path.join(path.resolve(projectRoot), ".api-testing", "project.json"), "utf8"));
    if (value?.schemaVersion !== 1 || typeof value.collectionPath !== "string") return undefined;
    return { schemaVersion: 1, collectionPath: value.collectionPath, locale: parseLocale(value.locale) };
  } catch (error: any) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

export async function readProjectLocale(projectRoot: string, fallback: SupportedLocale = DEFAULT_LOCALE): Promise<SupportedLocale> {
  return (await readProjectConfig(projectRoot))?.locale ?? fallback;
}

export async function readCollectionLocale(collectionPath: string, fallback: SupportedLocale = DEFAULT_LOCALE): Promise<SupportedLocale> {
  const metadataDirectory = await resolveProjectMetadataDirectory(collectionPath);
  try {
    const value = JSON.parse(await fs.readFile(path.join(metadataDirectory, "project.json"), "utf8"));
    return parseLocale(value?.locale, fallback);
  } catch (error: any) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return fallback;
    throw error;
  }
}

export async function resolveProjectMetadataDirectory(collectionPath: string): Promise<string> {
  const collectionRoot = path.resolve(collectionPath);
  let candidate = path.dirname(collectionRoot);
  const volumeRoot = path.parse(candidate).root;
  while (true) {
    const metadata = path.join(candidate, ".api-testing");
    try {
      const project = JSON.parse(await fs.readFile(path.join(metadata, "project.json"), "utf8"));
      if (project?.schemaVersion === 1 && typeof project.collectionPath === "string") {
        if (path.resolve(candidate, project.collectionPath) === collectionRoot) return metadata;
      }
    } catch (error: any) {
      if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    }
    if (candidate === volumeRoot) break;
    candidate = path.dirname(candidate);
  }
  return path.join(path.dirname(collectionRoot), ".api-testing");
}

export async function canonicalTestRecordDirectory(collectionPath: string): Promise<string> {
  return path.join(await resolveProjectMetadataDirectory(collectionPath), "generated-tests");
}

export async function legacyTestRecordDirectories(collectionPath: string): Promise<string[]> {
  return [
    path.join(await resolveProjectMetadataDirectory(collectionPath), "drafts"),
    path.join(path.resolve(collectionPath), ".api-j", "drafts"),
  ];
}
