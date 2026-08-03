import * as path from "path";
import { ANTLRErrorListener, CharStreams, CommonTokenStream, RecognitionException, Recognizer } from "antlr4ts";
import { ParseTreeListener, ParseTreeWalker } from "antlr4ts/tree";
import { CommentListener } from "../parser/CommentListener";
import { JavaLexer } from "../parser/JavaLexer";
import { JavaParser } from "../parser/JavaParser";
import { ParsingOpenApiAccumulator } from "../parser/ParsingOpenApiAccumulator";
import { SpringControllerListener } from "../parser/SpringControllerListener";
import { DEFAULT_LOCALE } from "../i18n/Locale";
import { AnalyzerFileSystem, NodeAnalyzerFileSystem } from "./FileSystem";
import {
  AnalysisResult,
  AnalyzerOptions,
  ApiOperationModel,
  Diagnostic,
} from "./types";

const DEFAULT_EXCLUDES = [".git", ".idea", ".vscode", "build", "node_modules", "out", "target"];

export class SpringAnalyzer {
  constructor(private readonly fileSystem: AnalyzerFileSystem = new NodeAnalyzerFileSystem()) {}

  async analyze(rootPath: string, options: AnalyzerOptions = {}): Promise<AnalysisResult> {
    const diagnostics: Diagnostic[] = [];
    const resolvedRoot = path.resolve(rootPath);
    const openapiGenerator = new ParsingOpenApiAccumulator();
    const listener = new SpringControllerListener(openapiGenerator, options.locale ?? DEFAULT_LOCALE);
    let files: string[] = [];

    try {
      files = options.sourceFiles?.length
        ? options.sourceFiles.map((file) => path.resolve(resolvedRoot, file)).sort()
        : await this.fileSystem.findJavaFiles(
          resolvedRoot,
          [...DEFAULT_EXCLUDES, ...(options.excludeDirectories ?? [])]
        );
    } catch (error) {
      diagnostics.push({
        code: "SPRING_SCAN_FAILED",
        severity: "error",
        message: `Unable to scan Spring project: ${formatError(error)}`,
        file: resolvedRoot,
      });
    }

    files = files.filter((file) => matchesPathFilters(resolvedRoot, file, options));

    for (const file of files) {
      try {
        const source = await this.fileSystem.readTextFile(file);
        if (!matchesSourceFilters(source, options)) {
          continue;
        }

        listener.setSourceContext(file, source);
        const lexer = new JavaLexer(CharStreams.fromString(source));
        const syntaxErrors = new SyntaxDiagnosticListener(file, diagnostics);
        lexer.removeErrorListeners();
        lexer.addErrorListener(syntaxErrors);
        const tokens = new CommonTokenStream(lexer);
        const parser = new JavaParser(tokens);
        parser.removeErrorListeners();
        parser.addErrorListener(syntaxErrors);
        const tree = parser.compilationUnit();
        const commentListener = new CommentListener(tokens.getTokens(), listener);

        ParseTreeWalker.DEFAULT.walk(commentListener as ParseTreeListener, tree);
        ParseTreeWalker.DEFAULT.walk(listener as ParseTreeListener, tree);
      } catch (error) {
        diagnostics.push({
          code: "SPRING_FILE_PARSE_FAILED",
          severity: "error",
          message: `Unable to parse Java source: ${formatError(error)}`,
          file,
        });
      }
    }

    // Endpoints are emitted here rather than during the walk: a controller can
    // inherit its mapping from an interface or base class declared in a file
    // that is parsed later.
    listener.finalizeAnalysis();

    // Propagate any listener-level diagnostics (previously swallowed by console.error)
    diagnostics.push(...listener.diagnostics);

    const operations: ApiOperationModel[] = listener.endpoints
      .map((endpoint) => ({
        sourceKey: endpoint.sourceKey,
        operationId: endpoint.operationId,
        controllerClass: endpoint.controllerClass,
        javaMethod: endpoint.javaMethod,
        httpMethod: endpoint.method.toUpperCase(),
        path: endpoint.path,
        summary: endpoint.description,
        parameters: endpoint.parameters.map((parameter) => ({
          name: parameter.name,
          in: parameter.in || "query" as const,
          required: Boolean(parameter.required),
          description: parameter.description || undefined,
          schema: parameter.schema,
        })),
        requestBody: endpoint.requestBody,
        responses: endpoint.responses,
        sourceLocation: {
          file: slash(path.relative(resolvedRoot, endpoint.location.filePath)),
          line: endpoint.location.line,
          character: endpoint.location.character,
        },
      }))
      .sort(compareOperations);

    addDuplicateDiagnostics(operations, diagnostics);
    if (listener.controllerClasses.size === 0 && diagnostics.every((item) => item.severity !== "error")) {
      diagnostics.push({
        code: "SPRING_NO_CONTROLLERS",
        severity: "warning",
        message: "No Spring MVC controllers were found.",
        file: resolvedRoot,
      });
    }

    const schemas = stableObject(openapiGenerator.openapi.components.schemas);
    return {
      project: {
        rootPath: resolvedRoot,
        operations,
        schemas,
      },
      diagnostics,
      stats: {
        scannedFileCount: files.length,
        controllerCount: listener.controllerClasses.size,
        operationCount: operations.length,
        schemaCount: Object.keys(schemas).length,
      },
    };
  }
}

class SyntaxDiagnosticListener implements ANTLRErrorListener<any> {
  constructor(
    private readonly file: string,
    private readonly diagnostics: Diagnostic[]
  ) {}

  syntaxError<T>(
    _recognizer: Recognizer<T, any>,
    _offendingSymbol: T | undefined,
    line: number,
    charPositionInLine: number,
    message: string,
    _error: RecognitionException | undefined
  ): void {
    this.diagnostics.push({
      code: "SPRING_JAVA_SYNTAX_ERROR",
      severity: "error",
      message,
      file: this.file,
      line,
      character: charPositionInLine,
    });
  }
}

function matchesPathFilters(rootPath: string, filePath: string, options: AnalyzerOptions): boolean {
  const relativePath = path.relative(rootPath, filePath).replace(/\\/g, "/");
  if (options.modules?.length && !options.modules.some((module) => relativePath.startsWith(`${module}/`))) {
    return false;
  }
  return true;
}

function matchesSourceFilters(source: string, options: AnalyzerOptions): boolean {
  const packageName = source.match(/\bpackage\s+([\w.]+)\s*;/)?.[1] ?? "";
  if (options.packageNames?.length && !options.packageNames.some((name) => packageName.startsWith(name))) {
    return false;
  }
  if (options.controllers?.length) {
    const classNames = [...source.matchAll(/\b(?:class|record)\s+(\w+)/g)].map((match) => match[1]);
    return options.controllers.some((name) => classNames.includes(name));
  }
  return true;
}

function addDuplicateDiagnostics(operations: ApiOperationModel[], diagnostics: Diagnostic[]): void {
  const routes = new Map<string, ApiOperationModel>();
  const sources = new Map<string, ApiOperationModel>();
  for (const operation of operations) {
    addDuplicateDiagnostic(routes, `${operation.httpMethod} ${operation.path}`, operation, "SPRING_DUPLICATE_ROUTE", diagnostics);
    addDuplicateDiagnostic(sources, operation.sourceKey, operation, "SPRING_DUPLICATE_SOURCE_KEY", diagnostics);
  }
}

function addDuplicateDiagnostic(
  seen: Map<string, ApiOperationModel>,
  key: string,
  operation: ApiOperationModel,
  code: string,
  diagnostics: Diagnostic[]
): void {
  if (seen.has(key)) {
    diagnostics.push({
      code,
      severity: "warning",
      message: `Duplicate API operation: ${key}`,
      ...operation.sourceLocation,
    });
  } else {
    seen.set(key, operation);
  }
}

function compareOperations(left: ApiOperationModel, right: ApiOperationModel): number {
  return left.path.localeCompare(right.path)
    || left.httpMethod.localeCompare(right.httpMethod)
    || left.sourceKey.localeCompare(right.sourceKey);
}

function stableObject(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function slash(value: string): string {
  return value.replace(/\\/g, "/");
}
