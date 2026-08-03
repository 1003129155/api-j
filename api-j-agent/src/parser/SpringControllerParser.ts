import * as vscode from "vscode";
import * as path from "path";
import { AnalysisResult } from "../analyzer/types";
import { SpringAnalyzer } from "../analyzer/SpringAnalyzer";
import { ApiEndpoint } from "../types/index.js";
import { parseLocale } from "../i18n/Locale";

export class SpringControllerParser {
  private lastResults: AnalysisResult[] = [];

  async parse(): Promise<ApiEndpoint[]> {
    const roots = vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ?? [];
    const analyzer = new SpringAnalyzer();
    this.lastResults = await Promise.all(roots.map((root) => analyzer.analyze(root, {
      locale: parseLocale(vscode.workspace.getConfiguration("apiJ", vscode.Uri.file(root)).get("locale")),
    })));

    return this.lastResults.flatMap((result) => result.project.operations.map((operation) => ({
      id: operation.sourceKey,
      sourceKey: operation.sourceKey,
      operationId: operation.operationId,
      controllerClass: operation.controllerClass,
      javaMethod: operation.javaMethod,
      path: operation.path,
      method: operation.httpMethod.toLowerCase(),
      description: operation.summary,
      parameters: operation.parameters.map((parameter) => ({
        name: parameter.name,
        parameterType: parameter.in,
        type: readSchemaType(parameter.schema),
        required: parameter.required,
        description: parameter.description,
        in: parameter.in,
        schema: parameter.schema,
      })),
      responses: operation.responses,
      requestBody: operation.requestBody,
      group: operation.controllerClass,
      location: {
        filePath: path.isAbsolute(operation.sourceLocation.file)
          ? operation.sourceLocation.file
          : path.join(result.project.rootPath, operation.sourceLocation.file),
        line: operation.sourceLocation.line,
        character: operation.sourceLocation.character,
      },
      schemas: result.project.schemas,
    })));
  }

  getDiagnostics(): AnalysisResult["diagnostics"] {
    return this.lastResults.flatMap((result) => result.diagnostics);
  }
}

function readSchemaType(schema: unknown): string {
  if (schema && typeof schema === "object" && "type" in schema && typeof schema.type === "string") {
    return schema.type;
  }
  return "object";
}
