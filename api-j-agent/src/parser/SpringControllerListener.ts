import { ParseTreeListener } from "antlr4ts/tree";
import { createHash } from "crypto";
import {
  ClassDeclarationContext,
  EnumDeclarationContext,
  InterfaceCommonBodyDeclarationContext,
  InterfaceDeclarationContext,
  MethodDeclarationContext,
  RecordDeclarationContext,
} from "./JavaParser";

import { ApiEndpoint } from "../types/index.js";
import { describeMethodName, SupportedLocale } from "../i18n/Locale";
import {
  isJavaFileType,
  JAVA_BASIC_TYPES,
  mapJavaTypeToOpenApi,
  mapJavaTypeToOpenApiFormat,
  getWrapperFields,
} from "../util/javaTypes";
import { isCollectionType, isMapType, parseGenericType, unwrapOptional } from "../util/genericType";
import {
  accessorPropertyName,
  applyNamingStrategy,
  NamingStrategy,
  resolveNamingStrategy,
} from "../util/jackson";
import {
  annotationBoolean,
  annotationHas,
  annotationValue,
  annotationValues,
  findAnnotation,
  httpStatusReason,
  JavaAnnotation,
  parseJavaAnnotation,
  resolveHttpStatusCode,
  resolveMediaType,
  resolveRequestMethod,
  splitAnnotationRun,
} from "../util/javaAnnotation";
import { ParsingOpenApiAccumulator } from "./ParsingOpenApiAccumulator";

// ─── Diagnostic interface (matches analyzer/types.ts shape) ────────
export interface ListenerDiagnostic {
  code: string;
  severity: "error" | "warning";
  message: string;
  file: string;
  line?: number;
  character?: number;
}

// ─── Public schema shape ──────────────────────────────────────────
export interface SchemaObject {
  type?: string;
  format?: string;
  description?: string;
  items?: SchemaObject;
  $ref?: string;
  enum?: unknown[];
  example?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  additionalProperties?: SchemaObject;
  properties?: Record<string, SchemaObject>;
  required?: string[];
}

interface ParameterObject {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  schema: SchemaObject;
  description: string;
  required: boolean;
  example?: string;
}

interface ResponseObject {
  description: string;
  content?: Record<string, { schema: SchemaObject }>;
}

interface RequestBodyObject {
  required: boolean;
  content: Record<string, { schema: SchemaObject }>;
}

interface OperationObject {
  summary: string;
  tags: string[];
  description: string;
  parameters: ParameterObject[];
  responses: Record<string, ResponseObject>;
  requestBody?: RequestBodyObject;
}

// ─── Internal model ───────────────────────────────────────────────

/** Everything needed to resolve a simple type name written in one source file. */
interface SourceScope {
  filePath: string;
  packageName: string;
  /** Fully qualified single-type imports. */
  imports: string[];
  /** Package names from on-demand (`import pkg.*`) imports. */
  wildcardImports: string[];
  /** Enclosing type simple names, outermost first. */
  enclosing: string[];
  /**
   * Type variables visible here, mapped to the type they are bound to.
   * `null` means the variable is in scope but unbound, which happens when a
   * generic class is rendered on its own rather than as a parameterisation.
   */
  typeVariables?: ReadonlyMap<string, string | null>;
}

interface CapturedParameter {
  name: string;
  type: string;
  annotations: string[];
}

/** A method declaration captured as plain data, independent of the parse tree. */
interface DeclaredMethod {
  name: string;
  arity: number;
  scope: SourceScope;
  comment: string;
  annotations: string[];
  parameters: CapturedParameter[];
  returnType: string;
  /** Token text of the method body, retained for ResponseEntity status inference. */
  bodyText: string;
  line: number;
  character: number;
  /** The HTTP mapping annotation text declared on this method, if any. */
  mappingText?: string;
  hidden: boolean;
}

type TypeKind = "class" | "interface" | "record" | "enum";

/** A class/interface/record/enum declaration and its Spring metadata. */
interface DeclaredType {
  simpleName: string;
  /** Nested chain without the package, e.g. `OrderController.OrderDto`. */
  nestedName: string;
  qualifiedName: string;
  packageName: string;
  scope: SourceScope;
  kind: TypeKind;
  isController: boolean;
  ctx?: ClassDeclarationContext;
  /** Declared type variable names, in declaration order. */
  typeParameters: string[];
  enumValues?: string[];
  /** Name this type occupies in `components.schemas`, once built. */
  schemaName?: string;
  /** Description resolved while the declaring file was walked. */
  schemaDescription?: string;
  basePaths: string[];
  produces: string[];
  consumes: string[];
  responseStatus?: string;
  responseStatusReason?: string;
  /** `extends` first, then `implements`, as written in source. */
  superTypes: string[];
  methods: DeclaredMethod[];
  classComment: string;
}

/** A `$ref` whose target schema name is resolved after every file is parsed. */
interface PendingReference {
  target: SchemaObject;
  typeName: string;
  scope: SourceScope;
}

interface PendingSchemaExtends {
  childSchemaName: string;
  parentTypeName: string;
  /**
   * Type arguments the child fixed on its superclass, e.g. `UserPage extends
   * PageBase<UserDto>`. Dropping these is how an inherited `List<E>` arrives
   * with `E` still unknown.
   */
  parentArgs: string[];
  scope: SourceScope;
}

/**
 * A parameterised type use (`Result<OrderDto>`) whose schema is built after
 * every file is parsed. Deferring it means the declaring class does not have to
 * be parsed before the file that uses it.
 */
interface PendingSpecialization {
  target: SchemaObject;
  outer: string;
  args: string[];
  scope: SourceScope;
}

/** One property on its way into a schema, before Jackson renaming is applied. */
interface MemberDraft {
  /** Java property name: the field name, or the de-beaned accessor name. */
  javaName: string;
  schema: SchemaObject;
  /** Wire name from an explicit `@JsonProperty`, which overrides any strategy. */
  explicitName?: string;
  required: boolean;
  /** Set by `@JsonIgnore` on either the field or its accessor. */
  ignored: boolean;
}

/** Per-type scope entry pushed while walking a type declaration. */
interface TypeScopeFrame {
  declared?: DeclaredType;
}

/** Mapping annotation name to the HTTP methods it implies. */
const HTTP_MAPPING_ANNOTATIONS: ReadonlyMap<string, string[]> = new Map([
  ["GetMapping", ["get"]],
  ["PostMapping", ["post"]],
  ["PutMapping", ["put"]],
  ["PatchMapping", ["patch"]],
  ["DeleteMapping", ["delete"]],
  ["RequestMapping", []],
]);

const DEFAULT_MEDIA_TYPE = "application/json";
const MULTIPART_MEDIA_TYPE = "multipart/form-data";
const BINARY_SCHEMA: Readonly<SchemaObject> = { type: "string", format: "binary" };

// ─── Main Listener ─────────────────────────────────────────────────
export class SpringControllerListener implements ParseTreeListener {
  readonly openapi: ParsingOpenApiAccumulator;
  comments: Map<string, string[]> = new Map();
  /** Kept for backward compatibility with external callers. */
  classDefinitions: Map<string, ClassDeclarationContext> = new Map();
  enumDefinitions: Map<string, string[]> = new Map();
  endpoints: ApiEndpoint[] = [];
  controllerClasses: Set<string> = new Set();
  diagnostics: ListenerDiagnostic[] = [];

  private filePath = "";
  private packageName = "";
  private imports: string[] = [];
  private wildcardImports: string[] = [];
  /** Stack of enclosing type declarations, so a nested type cannot leak scope. */
  private typeStack: TypeScopeFrame[] = [];
  private declaredTypes: DeclaredType[] = [];
  private byQualifiedName: Map<string, DeclaredType> = new Map();
  private byNestedName: Map<string, DeclaredType[]> = new Map();
  private bySimpleName: Map<string, DeclaredType[]> = new Map();
  private schemaOwners: Map<string, DeclaredType> = new Map();
  private pendingReferences: PendingReference[] = [];
  private pendingExtends: PendingSchemaExtends[] = [];
  private pendingSpecializations: PendingSpecialization[] = [];
  /** Child schema name to the parent schema name it inherits members from. */
  private schemaParents: Map<string, string> = new Map();
  private reportedCollisions: Set<string> = new Set();
  private reportedUnresolved: Set<string> = new Set();

  // ParseTreeListener interface stubs
  visitTerminal(): void {}
  visitErrorNode(): void {}
  enterEveryRule(): void {}
  exitEveryRule(): void {}

  constructor(
    openapiGenerator: ParsingOpenApiAccumulator,
    private readonly locale: SupportedLocale = "zh-CN"
  ) {
    this.openapi = openapiGenerator;
  }

  public setSourceContext(filePath: string, source: string): void {
    this.filePath = filePath;
    this.packageName = source.match(/\bpackage\s+([\w.]+)\s*;/)?.[1] ?? "";
    this.imports = [];
    this.wildcardImports = [];
    for (const match of source.matchAll(/\bimport\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;/g)) {
      if (match[2]) this.wildcardImports.push(match[1]);
      else this.imports.push(match[1]);
    }
    this.typeStack = [];
  }

  private currentScope(): SourceScope {
    return {
      filePath: this.filePath,
      packageName: this.packageName,
      imports: this.imports,
      wildcardImports: this.wildcardImports,
      enclosing: this.typeStack.map((frame) => frame.declared?.simpleName ?? "").filter(Boolean),
    };
  }

  private currentFrame(): TypeScopeFrame | undefined {
    return this.typeStack[this.typeStack.length - 1];
  }

  // ─── Comment helpers ───────────────────────────────────────────
  private getComment(ctx: { text: string }): string {
    const comments = this.comments.get(ctx.text);
    return comments && comments.length > 0 ? comments[0].replace("//", "").trim() : "";
  }

  private extractApiFolder(comments: string[]): string {
    for (const comment of comments) {
      const match = comment.match(/@apiFolder\s+(.+)/);
      if (match) return match[1].trim();
    }
    return "";
  }

  private getClassApiFolder(ctx: { text: string }): string {
    return this.extractApiFolder(this.comments.get(ctx.text) || []);
  }

  private findParamComment(ctx: { text: string }): string {
    const comments = this.comments.get(ctx.text);
    return comments && comments.length > 0 ? comments[0].replace("//", "").trim() : "";
  }

  private generateDescriptionFromMethodName(methodName: string): string {
    return describeMethodName(methodName, this.locale);
  }

  // ─── Type declarations ─────────────────────────────────────────

  enterClassDeclaration(ctx: ClassDeclarationContext): void {
    const simpleName = ctx.identifier().text;
    const annotations = collectAnnotationTexts(ctx);
    const kind: TypeKind = "class";

    const isController = annotations.some(
      (text) => text.includes("RestController") || text.includes("Controller")
    );
    const isService = annotations.some((text) => text.includes("Service") || text.includes("ServiceImpl"));
    const isRepository = annotations.some(
      (text) => text.includes("Mapper") || text.includes("Repository") || text.includes("Dao")
    );
    const isInfrastructure = annotations.some(
      (text) => text.includes("SpringBootApplication") || text.includes("Configuration")
    );

    const superTypes: string[] = [];
    const superClass = ctx.EXTENDS?.() ? ctx.typeType?.()?.text : undefined;
    if (superClass) superTypes.push(stripGenerics(superClass));
    if (ctx.IMPLEMENTS?.()) {
      // `typeList` also covers a `permits` clause, so only the first list is the
      // implements clause.
      for (const entry of (ctx.typeList?.() ?? [])[0]?.typeType() ?? []) {
        superTypes.push(stripGenerics(entry.text));
      }
    }

    const declared = this.registerType({
      simpleName,
      kind,
      isController,
      annotations,
      superTypes,
      ctx,
      typeParameters: declaredTypeParameters(ctx),
      classComment: this.resolveClassComment(ctx, annotations, isController),
    });

    this.typeStack.push({ declared });

    if (isController) {
      this.controllerClasses.add(declared.qualifiedName);
      return;
    }
    if (isService || isRepository || isInfrastructure) return;
    // A type-level @RequestMapping marks a web handler base type, never a DTO.
    if (declared.basePaths.length > 0) return;

    this.classDefinitions.set(simpleName, ctx);
    this.ensureSchema(declared);
  }

  exitClassDeclaration(): void {
    this.typeStack.pop();
  }

  enterInterfaceDeclaration(ctx: InterfaceDeclarationContext): void {
    const simpleName = ctx.identifier().text;
    const annotations = collectAnnotationTexts(ctx);
    const superTypes: string[] = [];
    if (ctx.EXTENDS?.()) {
      for (const list of ctx.typeList?.() ?? []) {
        for (const entry of list.typeType()) superTypes.push(stripGenerics(entry.text));
      }
    }

    const declared = this.registerType({
      simpleName,
      kind: "interface",
      isController: false,
      annotations,
      superTypes,
      typeParameters: declaredTypeParameters(ctx),
      classComment: this.resolveClassComment(ctx, annotations, false),
    });

    this.typeStack.push({ declared });
  }

  exitInterfaceDeclaration(): void {
    this.typeStack.pop();
  }

  enterRecordDeclaration(ctx: RecordDeclarationContext): void {
    const simpleName = ctx.identifier().text;
    const declared = this.registerType({
      simpleName,
      kind: "record",
      isController: false,
      annotations: collectAnnotationTexts(ctx),
      superTypes: [],
      typeParameters: declaredTypeParameters(ctx),
      classComment: "",
    });
    this.typeStack.push({ declared });

    if (declared.schemaName) return;
    const schemaName = this.assignSchemaName(declared);
    const schema: SchemaObject = { type: "object", properties: {} };
    this.openapi.addSchema(schemaName, schema);

    const classAnnotations = collectAnnotationTexts(ctx);
    const naming = resolveNamingStrategy(
      annotationValue(findAnnotation(classAnnotations, "JsonNaming"), "value")
    );
    const scope: SourceScope = {
      ...this.currentScope(),
      typeVariables: unboundTypeVariables(declared),
    };
    const members = new Map<string, MemberDraft>();
    const components = ctx.recordHeader().recordComponentList()?.recordComponent() ?? [];
    for (const component of components) {
      const componentAnnotations = splitAnnotationRun(component.text);
      const javaName = component.identifier().text;
      const typeContext = component.typeType();
      const componentType = `${
        typeContext.classOrInterfaceType()?.text ?? typeContext.primitiveType()?.text ?? "Object"
      }${"[]".repeat(typeContext.LBRACK().length)}`;
      const fieldSchema = this.parseFieldSchema(componentType, scope, componentAnnotations);
      const draft: MemberDraft = { javaName, schema: fieldSchema, required: false, ignored: false };

      const schemaAnnotation = findAnnotation(componentAnnotations, "Schema");
      const apiModelProperty = findAnnotation(componentAnnotations, "ApiModelProperty");
      if (schemaAnnotation) {
        if (annotationBoolean(schemaAnnotation, "hidden") === true) continue;
        this.applySchemaAnnotation(schemaAnnotation, fieldSchema, draft);
      } else if (apiModelProperty) {
        if (annotationBoolean(apiModelProperty, "hidden") === true) continue;
        this.applyApiModelProperty(apiModelProperty, fieldSchema, draft);
      }

      if (componentAnnotations.some((text) => /^@(NotNull|NotBlank|NotEmpty)\b/.test(text))) {
        draft.required = true;
      }
      applyJacksonMember(componentAnnotations, draft);
      members.set(javaName, draft);
    }

    finalizeMembers(schema, members, naming);
  }

  exitRecordDeclaration(): void {
    this.typeStack.pop();
  }

  enterEnumDeclaration(ctx: EnumDeclarationContext): void {
    const simpleName = ctx.identifier().text;
    const constants = ctx.enumConstants()?.enumConstant() ?? [];
    const values = constants.map((constant) => constant.identifier().text);

    const declared = this.registerType({
      simpleName,
      kind: "enum",
      isController: false,
      annotations: collectAnnotationTexts(ctx),
      superTypes: [],
      classComment: "",
    });
    declared.enumValues = values;
    if (values.length > 0) this.enumDefinitions.set(simpleName, values);

    this.typeStack.push({ declared });
  }

  exitEnumDeclaration(): void {
    this.typeStack.pop();
  }

  private resolveClassComment(
    ctx: { text: string },
    annotations: string[],
    isController: boolean
  ): string {
    const tag = findAnnotation(annotations, "Tag");
    const api = findAnnotation(annotations, "Api");
    const folder = this.getClassApiFolder(ctx);
    const comment = this.getComment(ctx);
    if (isController && tag) {
      return annotationValue(tag, "name") || annotationValue(tag, "description") || folder || comment;
    }
    if (isController && api) {
      return annotationValue(api, "tags") || annotationValue(api, "description") || folder || comment;
    }
    return folder || comment;
  }

  private registerType(input: {
    simpleName: string;
    kind: TypeKind;
    isController: boolean;
    annotations: string[];
    superTypes: string[];
    ctx?: ClassDeclarationContext;
    typeParameters?: string[];
    classComment: string;
  }): DeclaredType {
    const scope = this.currentScope();
    const nestedName = [...scope.enclosing, input.simpleName].join(".");
    const qualifiedName = scope.packageName ? `${scope.packageName}.${nestedName}` : nestedName;

    const existing = this.byQualifiedName.get(qualifiedName);
    if (existing) return existing;

    const mapping = findAnnotation(input.annotations, "RequestMapping");
    const responseStatus = findAnnotation(input.annotations, "ResponseStatus");
    const declared: DeclaredType = {
      simpleName: input.simpleName,
      nestedName,
      qualifiedName,
      packageName: scope.packageName,
      scope,
      kind: input.kind,
      isController: input.isController,
      ctx: input.ctx,
      typeParameters: input.typeParameters ?? [],
      basePaths: mappingPaths(mapping),
      produces: mediaTypes(annotationValues(mapping, "produces")),
      consumes: mediaTypes(annotationValues(mapping, "consumes")),
      responseStatus: annotationValue(responseStatus, "value", "code"),
      responseStatusReason: annotationValue(responseStatus, "reason"),
      superTypes: input.superTypes,
      methods: [],
      classComment: input.classComment,
    };

    this.declaredTypes.push(declared);
    this.byQualifiedName.set(qualifiedName, declared);
    pushToIndex(this.byNestedName, nestedName, declared);
    pushToIndex(this.bySimpleName, input.simpleName, declared);
    return declared;
  }

  // ─── Type reference resolution ─────────────────────────────────

  /**
   * Resolve a type name as written in source to its declaration.
   * Mirrors Java's own lookup order: enclosing types, explicit imports,
   * same package, then on-demand imports.
   */
  private resolveDeclaredType(typeName: string, scope: SourceScope): DeclaredType | undefined {
    const name = stripGenerics(typeName).replace(/\[\]$/, "");
    if (!name) return undefined;

    const direct = this.byQualifiedName.get(name);
    if (direct) return direct;

    // Enclosing types, innermost first.
    for (let depth = scope.enclosing.length; depth >= 0; depth--) {
      const nested = [...scope.enclosing.slice(0, depth), name].join(".");
      const candidates = this.byNestedName.get(nested);
      const sameFile = candidates?.find((entry) => entry.packageName === scope.packageName);
      if (sameFile) return sameFile;
    }

    const head = name.split(".")[0];
    const tail = name.split(".").slice(1).join(".");
    for (const imported of scope.imports) {
      if (imported === name || imported.endsWith(`.${head}`)) {
        const qualified = tail ? `${imported}.${tail}` : imported;
        const match = this.byQualifiedName.get(qualified);
        if (match) return match;
      }
    }

    if (scope.packageName) {
      const samePackage = this.byQualifiedName.get(`${scope.packageName}.${name}`);
      if (samePackage) return samePackage;
    }

    for (const wildcard of scope.wildcardImports) {
      const match = this.byQualifiedName.get(`${wildcard}.${name}`);
      if (match) return match;
    }

    const nested = this.byNestedName.get(name);
    if (nested?.length === 1) return nested[0];
    const simple = this.bySimpleName.get(name.slice(name.lastIndexOf(".") + 1));
    if (simple?.length === 1) return simple[0];
    return undefined;
  }

  /**
   * Pick the `components.schemas` key for a type. The first declaration to ask
   * keeps the simple name; later types with the same simple name fall back to
   * their nested or fully qualified name so their shape is never dropped.
   */
  private assignSchemaName(declared: DeclaredType): string {
    if (declared.schemaName) return declared.schemaName;

    const candidates = [declared.simpleName, declared.nestedName, declared.qualifiedName];
    let chosen = declared.qualifiedName;
    for (const candidate of candidates) {
      const owner = this.schemaOwners.get(candidate);
      if (!owner || owner === declared) {
        chosen = candidate;
        break;
      }
    }

    if (chosen !== declared.simpleName) {
      const owner = this.schemaOwners.get(declared.simpleName);
      const key = `${owner?.qualifiedName}|${declared.qualifiedName}`;
      if (owner && !this.reportedCollisions.has(key)) {
        this.reportedCollisions.add(key);
        this.diagnostics.push({
          code: "SPRING_SCHEMA_NAME_COLLISION",
          severity: "warning",
          message:
            `Schema name "${declared.simpleName}" is already used by ${owner.qualifiedName}; ` +
            `${declared.qualifiedName} is exposed as "${chosen}".`,
          file: declared.scope.filePath,
        });
      }
    }

    declared.schemaName = chosen;
    this.schemaOwners.set(chosen, declared);
    return chosen;
  }

  /** Build a type's schema if it has not been built yet, returning its schema name. */
  private ensureSchema(declared: DeclaredType): string | undefined {
    if (declared.schemaName) return declared.schemaName;
    if (declared.kind === "enum") return undefined;
    if (!declared.ctx) return undefined;
    return this.parseClassSchema(declared, declared.ctx);
  }

  // ─── Schema generation ─────────────────────────────────────────

  private parseClassSchema(declared: DeclaredType, ctx: ClassDeclarationContext): string {
    const schemaName = this.assignSchemaName(declared);
    // Rendered on its own, a generic class has its type variables in scope but
    // bound to nothing.
    this.buildClassSchema(declared, ctx, schemaName, unboundTypeVariables(declared));
    return schemaName;
  }

  /**
   * Build a class schema under an explicit name, with the given type variable
   * bindings. The schema is registered before its members are resolved so a type
   * that refers back to itself terminates.
   */
  private buildClassSchema(
    declared: DeclaredType,
    ctx: ClassDeclarationContext,
    schemaName: string,
    typeVariables: ReadonlyMap<string, string | null>
  ): void {
    const scope: SourceScope = { ...declared.scope, typeVariables };

    if (ctx.EXTENDS?.() && ctx.typeType?.()) {
      // Bind before parsing: `class Sub<T> extends Base<T>` has to carry the
      // argument the child was specialised with into the parent.
      const superText = bindTypeVariables(ctx.typeType()!.text, typeVariables).replace(/\[\]$/, "");
      const parsedSuper = parseGenericType(superText);
      if (/^[A-Za-z_]/.test(parsedSuper.outer)) {
        this.pendingExtends.push({
          childSchemaName: schemaName,
          parentTypeName: parsedSuper.outer,
          parentArgs: parsedSuper.args,
          scope,
        });
      }
    }

    const schema: SchemaObject & { description: string } = {
      type: "object",
      properties: {},
      description: "",
    };
    this.openapi.addSchema(schemaName, schema);

    const annotations = collectAnnotationTexts(ctx);
    const classSchemaAnnotation = findAnnotation(annotations, "Schema");
    const apiModel = findAnnotation(annotations, "ApiModel");
    // Javadoc is only reachable while the declaring file is being walked, so the
    // resolved text is cached: a specialisation built later reuses it instead of
    // coming out blank.
    const description =
      annotationValue(classSchemaAnnotation, "description") ||
      annotationValue(apiModel, "description") ||
      this.getComment(ctx) ||
      declared.schemaDescription ||
      "";
    declared.schemaDescription ??= description || undefined;
    schema.description = description;

    const naming = resolveNamingStrategy(
      annotationValue(findAnnotation(annotations, "JsonNaming"), "value")
    );
    const members = new Map<string, MemberDraft>();

    for (const declaration of ctx.classBody().classBodyDeclaration()) {
      const member = declaration.memberDeclaration();
      if (!member) continue;
      if (isStaticOrTransient(declaration)) continue;

      const fieldDecl = member.fieldDeclaration();
      if (fieldDecl) {
        this.collectFieldMember(members, declaration, fieldDecl, scope);
        continue;
      }
      const methodDecl = member.methodDeclaration?.();
      if (methodDecl) this.collectAccessorMember(members, declaration, methodDecl, scope);
    }

    finalizeMembers(schema, members, naming);
  }

  /** Add or update the draft contributed by a field declaration. */
  private collectFieldMember(
    members: Map<string, MemberDraft>,
    declaration: { modifier?(): unknown[] },
    fieldDecl: {
      typeType(): { text: string };
      variableDeclarators(): {
        variableDeclarator(index: number): { variableDeclaratorId(): { identifier(): { text: string } } };
      };
      text: string;
    },
    scope: SourceScope
  ): void {
    const fieldType = fieldDecl.typeType().text;
    const javaName = fieldDecl
      .variableDeclarators()
      .variableDeclarator(0)
      .variableDeclaratorId()
      .identifier().text;
    const fieldAnnotations = collectMemberAnnotationTexts(
      declaration as Parameters<typeof collectMemberAnnotationTexts>[0]
    );
    const fieldSchema = this.parseFieldSchema(fieldType, scope, fieldAnnotations);
    const draft: MemberDraft = { javaName, schema: fieldSchema, required: false, ignored: false };

    const schemaAnnotation = findAnnotation(fieldAnnotations, "Schema");
    const apiModelProperty = findAnnotation(fieldAnnotations, "ApiModelProperty");
    if (schemaAnnotation) {
      if (annotationBoolean(schemaAnnotation, "hidden") === true) return;
      this.applySchemaAnnotation(schemaAnnotation, fieldSchema, draft);
    } else if (apiModelProperty) {
      if (annotationBoolean(apiModelProperty, "hidden") === true) return;
      this.applyApiModelProperty(apiModelProperty, fieldSchema, draft);
    } else {
      const fieldComment = this.findParamComment(fieldDecl);
      if (fieldComment) fieldSchema.description = fieldComment.trim();
    }

    if (fieldAnnotations.some((text) => /^@(NotNull|NotBlank|NotEmpty)\b/.test(text))) {
      draft.required = true;
    }
    applyJacksonMember(fieldAnnotations, draft);
    members.set(javaName, draft);
  }

  /**
   * Contribute the property a getter exposes.
   *
   * A getter backed by a field does not add a second property, but its
   * annotations still apply: `@JsonIgnore` on the accessor hides the field.
   */
  private collectAccessorMember(
    members: Map<string, MemberDraft>,
    declaration: { modifier?(): unknown[] },
    methodDecl: MethodDeclarationContext,
    scope: SourceScope
  ): void {
    const parameterCount =
      methodDecl.formalParameters().formalParameterList()?.formalParameter().length ?? 0;
    if (parameterCount > 0) return;

    const returnType = methodDecl.typeTypeOrVoid().text;
    if (returnType === "void" || returnType === "Void") return;

    const methodName = methodDecl.identifier()?.text ?? "";
    const javaName = accessorPropertyName(methodName, /^(boolean|Boolean)$/.test(returnType));
    if (!javaName) return;

    const accessorAnnotations = collectMemberAnnotationTexts(
      declaration as Parameters<typeof collectMemberAnnotationTexts>[0]
    );

    const existing = members.get(javaName);
    if (existing) {
      // The field already described the property; only re-apply the accessor's
      // own Jackson metadata on top of it.
      applyJacksonMember(accessorAnnotations, existing);
      return;
    }

    const schema = this.parseFieldSchema(returnType, scope, accessorAnnotations);
    const draft: MemberDraft = { javaName, schema, required: false, ignored: false };

    const schemaAnnotation = findAnnotation(accessorAnnotations, "Schema");
    const apiModelProperty = findAnnotation(accessorAnnotations, "ApiModelProperty");
    if (schemaAnnotation) {
      if (annotationBoolean(schemaAnnotation, "hidden") === true) return;
      this.applySchemaAnnotation(schemaAnnotation, schema, draft);
    } else if (apiModelProperty) {
      if (annotationBoolean(apiModelProperty, "hidden") === true) return;
      this.applyApiModelProperty(apiModelProperty, schema, draft);
    } else {
      const comment = this.getComment(methodDecl);
      if (comment) schema.description = comment.trim();
    }

    applyJacksonMember(accessorAnnotations, draft);
    members.set(javaName, draft);
  }

  private applySchemaAnnotation(
    annotation: JavaAnnotation,
    fieldSchema: SchemaObject,
    draft: MemberDraft
  ): void {
    const description = annotationValue(annotation, "description");
    if (description) fieldSchema.description = description;
    const requiredMode = annotationValue(annotation, "requiredMode");
    if (requiredMode?.endsWith("REQUIRED") || annotationBoolean(annotation, "required") === true) {
      draft.required = true;
    }
    const example = annotationValue(annotation, "example");
    if (example) fieldSchema.example = example;
    const allowable = annotationValues(annotation, "allowableValues");
    if (allowable.length > 0) fieldSchema.enum = allowable;
    const format = annotationValue(annotation, "format");
    if (format) fieldSchema.format = format;
    const defaultValue = annotationValue(annotation, "defaultValue");
    if (defaultValue !== undefined) fieldSchema.default = coerceDefault(defaultValue, fieldSchema);
  }

  private applyApiModelProperty(
    annotation: JavaAnnotation,
    fieldSchema: SchemaObject,
    draft: MemberDraft
  ): void {
    const value = annotationValue(annotation, "value");
    if (value) fieldSchema.description = value;
    if (annotationBoolean(annotation, "required") === true) draft.required = true;
    const example = annotationValue(annotation, "example");
    if (example) fieldSchema.example = example;
    const allowable = annotationValues(annotation, "allowableValues");
    if (allowable.length === 1) {
      const rangeMatch = allowable[0].match(/range\[(\d+),(\d+)\]/);
      if (rangeMatch) {
        fieldSchema.minimum = parseInt(rangeMatch[1], 10);
        fieldSchema.maximum = parseInt(rangeMatch[2], 10);
      } else {
        fieldSchema.enum = allowable[0].split(",").map((entry) => entry.trim());
      }
    } else if (allowable.length > 1) {
      fieldSchema.enum = allowable;
    }
  }

  /** Resolve the schema for a field/property type, deferring `$ref` naming. */
  parseFieldSchema(fieldType: string, scope?: SourceScope, annotations: string[] = []): SchemaObject {
    const effectiveScope = scope ?? this.currentScope();
    const bound = bindTypeVariables(fieldType, effectiveScope.typeVariables);
    // An unbound type variable describes an unknown type, which is an
    // unconstrained schema rather than a reference to a class called `T`.
    if (isUnconstrainedType(bound)) return {};
    const { type: withoutOptional } = unwrapOptional(bound);
    const parsed = parseGenericType(withoutOptional);

    if (parsed.isArray && parsed.outer === "byte") {
      return { type: "string", format: "byte" };
    }
    if (parsed.isArray) {
      return { type: "array", items: this.parseFieldSchema(parsed.outer, effectiveScope, annotations) };
    }
    if (isCollectionType(parsed.outer) && parsed.args.length >= 1) {
      return { type: "array", items: this.parseFieldSchema(parsed.args[0], effectiveScope, annotations) };
    }
    if (isMapType(parsed.outer) && parsed.args.length === 2) {
      return {
        type: "object",
        additionalProperties: this.parseFieldSchema(parsed.args[1], effectiveScope, annotations),
      };
    }
    if (isJavaFileType(parsed.outer)) {
      return { ...BINARY_SCHEMA };
    }
    if (parsed.args.length > 0) {
      return this.parameterizedSchema(parsed.outer, parsed.args, effectiveScope);
    }

    const baseType = parsed.outer;
    if (JAVA_BASIC_TYPES.has(baseType)) {
      return applyFormatAnnotations(basicSchema(baseType), annotations);
    }

    const declared = this.resolveDeclaredType(baseType, effectiveScope);
    if (declared?.kind === "enum") {
      return { type: "string", enum: declared.enumValues ?? [] };
    }
    if (this.enumDefinitions.has(baseType) && !declared) {
      return { type: "string", enum: this.enumDefinitions.get(baseType) };
    }
    if (/^[A-Z]/.test(baseType) || declared) {
      return this.referenceSchema(baseType, effectiveScope);
    }
    return applyFormatAnnotations(basicSchema(baseType), annotations);
  }

  /**
   * Emit a `$ref` whose target name is finalised once all declarations are known.
   * The provisional name keeps output usable if the type is never declared.
   */
  private referenceSchema(typeName: string, scope: SourceScope): SchemaObject {
    const simple = typeName.slice(typeName.lastIndexOf(".") + 1);
    const schema: SchemaObject = { $ref: `#/components/schemas/${simple}` };
    this.pendingReferences.push({ target: schema, typeName, scope });
    return schema;
  }

  private parseRequestBodySchema(paramType: string, scope: SourceScope): SchemaObject {
    const bound = bindTypeVariables(paramType, scope.typeVariables);
    if (isUnconstrainedType(bound)) return {};
    const { type: withoutOptional } = unwrapOptional(bound);
    const parsed = parseGenericType(withoutOptional);

    if (parsed.isArray && parsed.outer === "byte") return { type: "string", format: "byte" };
    if (parsed.isArray) return { type: "array", items: this.parseRequestBodySchema(parsed.outer, scope) };
    if (isCollectionType(parsed.outer) && parsed.args.length >= 1) {
      return { type: "array", items: this.parseRequestBodySchema(parsed.args[0], scope) };
    }
    if (isMapType(parsed.outer) && parsed.args.length === 2) {
      return { type: "object", additionalProperties: this.parseRequestBodySchema(parsed.args[1], scope) };
    }
    if (JAVA_BASIC_TYPES.has(parsed.outer)) return basicSchema(parsed.outer);
    if (parsed.args.length > 0) return this.parameterizedSchema(parsed.outer, parsed.args, scope);

    const declared = this.resolveDeclaredType(parsed.outer, scope);
    if (declared?.kind === "enum") return { type: "string", enum: declared.enumValues ?? [] };
    return this.referenceSchema(parsed.outer, scope);
  }

  /** Schema for a path/query/header/cookie parameter. */
  private parseParameterSchema(paramType: string, scope: SourceScope, annotations: string[]): SchemaObject {
    const { type: withoutOptional } = unwrapOptional(paramType);
    const parsed = parseGenericType(withoutOptional);

    if (parsed.isArray && parsed.outer === "byte") return { type: "string", format: "byte" };
    if (parsed.isArray) {
      return { type: "array", items: this.parseParameterSchema(parsed.outer, scope, annotations) };
    }
    if (isCollectionType(parsed.outer) && parsed.args.length >= 1) {
      return { type: "array", items: this.parseParameterSchema(parsed.args[0], scope, annotations) };
    }
    if (isMapType(parsed.outer) && parsed.args.length === 2) {
      return {
        type: "object",
        additionalProperties: this.parseParameterSchema(parsed.args[1], scope, annotations),
      };
    }
    if (JAVA_BASIC_TYPES.has(parsed.outer)) {
      return applyFormatAnnotations(basicSchema(parsed.outer), annotations);
    }

    const declared = this.resolveDeclaredType(parsed.outer, scope);
    if (declared?.kind === "enum") return { type: "string", enum: declared.enumValues ?? [] };
    if (this.enumDefinitions.has(parsed.outer)) {
      return { type: "string", enum: this.enumDefinitions.get(parsed.outer) };
    }
    // Converted via a Spring Converter/Formatter: serialised as a plain string.
    return applyFormatAnnotations({ type: "string" }, annotations);
  }

  private parseResponseSchema(returnType: string, scope: SourceScope): SchemaObject | undefined {
    const bound = bindTypeVariables(returnType, scope.typeVariables);
    if (isUnconstrainedType(bound)) return {};
    const { type: withoutOptional } = unwrapOptional(bound);
    const parsed = parseGenericType(withoutOptional);

    if (
      (parsed.outer === "ResponseEntity" || parsed.outer === "HttpEntity" || parsed.outer === "Callable"
        || parsed.outer === "Mono" || parsed.outer === "DeferredResult")
      && parsed.args.length === 1
    ) {
      return this.parseResponseSchema(parsed.args[0], scope);
    }
    if (parsed.outer === "Flux" && parsed.args.length === 1) {
      return { type: "array", items: this.parseResponseSchema(parsed.args[0], scope) };
    }
    if (isSpringDataType(parsed.outer, "Page") && parsed.args.length === 1) {
      return this.springPageSchema(parsed.args[0], scope);
    }
    if (parsed.isArray && parsed.outer === "byte") return { type: "string", format: "byte" };
    if (parsed.isArray) {
      return { type: "array", items: this.parseResponseSchema(parsed.outer, scope) };
    }
    if (isCollectionType(parsed.outer) && parsed.args.length >= 1) {
      return { type: "array", items: this.parseResponseSchema(parsed.args[0], scope) };
    }
    if (isMapType(parsed.outer) && parsed.args.length === 2) {
      return { type: "object", additionalProperties: this.parseResponseSchema(parsed.args[1], scope) };
    }
    if (isJavaFileType(parsed.outer)) return { ...BINARY_SCHEMA };
    if (parsed.args.length > 0) {
      return this.parameterizedSchema(parsed.outer, parsed.args, scope);
    }
    if (JAVA_BASIC_TYPES.has(parsed.outer)) return basicSchema(parsed.outer);

    const declared = this.resolveDeclaredType(parsed.outer, scope);
    if (declared?.kind === "enum") return { type: "string", enum: declared.enumValues ?? [] };
    return this.referenceSchema(parsed.outer, scope);
  }

  private springPageSchema(contentType: string, scope: SourceScope): SchemaObject {
    const schemaName = specializedSchemaName("Page", [contentType]);
    if (!this.openapi.hasSchema(schemaName)) {
      this.openapi.addSchema(schemaName, {
        type: "object",
        description: `Spring Data Page<${contentType}>`,
        properties: {
          content: {
            type: "array",
            items: this.parseResponseSchema(contentType, scope) ?? {},
          },
          totalElements: basicSchema("long"),
          totalPages: basicSchema("int"),
          size: basicSchema("int"),
          number: basicSchema("int"),
          numberOfElements: basicSchema("int"),
          sort: {
            type: "object",
            properties: {
              empty: basicSchema("boolean"),
              sorted: basicSchema("boolean"),
              unsorted: basicSchema("boolean"),
            },
          },
          first: basicSchema("boolean"),
          last: basicSchema("boolean"),
          empty: basicSchema("boolean"),
        },
      });
    }
    return { $ref: `#/components/schemas/${schemaName}` };
  }

  /**
   * Schema for a parameterised type use such as `Result<OrderDto>`.
   *
   * Resolution is deferred to finalisation: the declaring class may live in a
   * file that has not been parsed yet, and guessing its shape from the class
   * name is how sibling fields get lost.
   */
  private parameterizedSchema(outer: string, args: string[], scope: SourceScope): SchemaObject {
    // Without knowing every argument there is nothing to specialise: naming the
    // result would invent a schema key that no real type use maps to.
    if (args.some(isUnconstrainedType)) return {};
    const target: SchemaObject = {};
    this.pendingSpecializations.push({ target, outer, args, scope });
    return target;
  }

  /**
   * Specialise a declared generic class by substituting its type arguments, or
   * fall back to a guessed wrapper layout when the class is not in the scanned
   * source at all.
   */
  private resolveSpecialization(pending: PendingSpecialization): void {
    const { target, outer, args, scope } = pending;
    const declared = this.resolveDeclaredType(outer, scope);

    if (declared?.kind === "enum") {
      target.type = "string";
      target.enum = declared.enumValues ?? [];
      return;
    }

    if (declared?.ctx && declared.typeParameters.length > 0) {
      const specializedName = this.specializeDeclaredType(declared, declared.ctx, args);
      target.$ref = `#/components/schemas/${specializedName}`;
      return;
    }

    if (declared) {
      // Declared, but not generic: the type arguments are not ours to apply.
      const schemaName = this.ensureSchema(declared);
      target.$ref = `#/components/schemas/${schemaName ?? declared.simpleName}`;
      return;
    }

    this.synthesizeWrapperSchema(target, outer, args, scope);
  }

  /**
   * Build, or reuse, the schema for a declared generic class with its type
   * arguments substituted, and return the schema name.
   *
   * Shared by parameterised type uses (`Result<OrderDto>`) and by parameterised
   * superclasses (`extends PageBase<UserDto>`), which must specialise the same
   * way or the inherited members lose their payload type.
   */
  private specializeDeclaredType(
    declared: DeclaredType,
    ctx: ClassDeclarationContext,
    args: string[]
  ): string {
    const specializedName = specializedSchemaName(this.assignSchemaName(declared), args);
    if (!this.openapi.hasSchema(specializedName)) {
      const bindings = new Map<string, string | null>();
      declared.typeParameters.forEach((parameter, index) => {
        bindings.set(parameter, args[index] ?? null);
      });
      this.buildClassSchema(declared, ctx, specializedName, bindings);
    }
    return specializedName;
  }

  /**
   * Last resort for a generic type that is not in the scanned source, typically
   * a wrapper supplied by a jar dependency. The layout is a guess drawn from a
   * table of conventional wrappers, so it is reported as unresolved.
   */
  private synthesizeWrapperSchema(
    target: SchemaObject,
    outer: string,
    args: string[],
    scope: SourceScope
  ): void {
    this.reportUnresolvedType(outer, scope);
    const specializedName = specializedSchemaName(outer, args);
    if (!this.openapi.hasSchema(specializedName)) {
      const schema: SchemaObject = {
        type: "object",
        properties: {},
        description: `${outer}<${args.join(", ")}>`,
      };
      this.openapi.addSchema(specializedName, schema);
      for (const [fieldName, fieldType] of Object.entries(getWrapperFields(outer))) {
        schema.properties![fieldName] =
          fieldType === "T" || fieldType === "DATA"
            ? this.parseResponseSchema(args[0] ?? "Object", scope) ?? {}
            : { type: fieldType };
      }
    }
    target.$ref = `#/components/schemas/${specializedName}`;
  }

  /**
   * Report a payload type whose schema could not be produced, once per type
   * name. The cause is spelled out because the two are fixed differently: one
   * needs the dependency on the scan path, the other needs analyzer support.
   */
  private reportUnresolvedType(
    typeName: string,
    scope: SourceScope,
    cause: "missing" | "no-schema" = "missing"
  ): void {
    if (this.reportedUnresolved.has(typeName)) return;
    this.reportedUnresolved.add(typeName);
    const reason =
      cause === "missing"
        ? "was not found in the scanned source, so its schema is incomplete. It is most likely "
          + "declared in a dependency."
        : "is declared without a readable body, so no schema was generated for it. Interfaces "
          + "and annotation types are serialised from accessors, which this analyzer does not "
          + "yet derive properties from.";
    this.diagnostics.push({
      code: "SPRING_UNRESOLVED_TYPE_REF",
      severity: "warning",
      message: `Type "${typeName}" is referenced by an API payload but ${reason}`,
      file: scope.filePath,
    });
  }

  // ─── Method declarations ───────────────────────────────────────

  enterMethodDeclaration(ctx: MethodDeclarationContext): void {
    const frame = this.currentFrame();
    if (!frame?.declared) return;

    const annotations = collectAnnotationTexts(ctx);
    const parameters =
      ctx.formalParameters().formalParameterList()?.formalParameter().map((parameter) => ({
        name: parameter.variableDeclaratorId().identifier().text,
        type: parameter.typeType().text,
        annotations: parameter.variableModifier()?.flatMap((mod) => mod.annotation()?.text || []) ?? [],
      })) ?? [];

    this.captureMethod(frame.declared, {
      name: ctx.identifier()?.text || "unknown",
      annotations,
      parameters,
      returnType: ctx.typeTypeOrVoid().text,
      bodyText: ctx.methodBody().text,
      comment: this.getComment(ctx),
      line: ctx.start.line,
      character: ctx.start.charPositionInLine,
    });
  }

  /** Method-body tokens are complete only after the walker exits the declaration. */
  exitMethodDeclaration(ctx: MethodDeclarationContext): void {
    const methods = this.currentFrame()?.declared?.methods;
    const captured = methods?.[methods.length - 1];
    if (captured && captured.name === (ctx.identifier()?.text || "unknown")) {
      captured.bodyText = ctx.methodBody().text;
    }
  }

  enterInterfaceCommonBodyDeclaration(ctx: InterfaceCommonBodyDeclarationContext): void {
    const frame = this.currentFrame();
    if (!frame?.declared) return;

    const annotations = [
      ...collectAnnotationTexts(ctx),
      ...ctx.annotation().map((annotation) => annotation.text),
    ];
    const parameters =
      ctx.formalParameters().formalParameterList()?.formalParameter().map((parameter) => ({
        name: parameter.variableDeclaratorId().identifier().text,
        type: parameter.typeType().text,
        annotations: parameter.variableModifier()?.flatMap((mod) => mod.annotation()?.text || []) ?? [],
      })) ?? [];

    this.captureMethod(frame.declared, {
      name: ctx.identifier()?.text || "unknown",
      annotations: [...new Set(annotations)],
      parameters,
      returnType: ctx.typeTypeOrVoid().text,
      bodyText: "",
      comment: this.getComment(ctx),
      line: ctx.start.line,
      character: ctx.start.charPositionInLine,
    });
  }

  private captureMethod(
    owner: DeclaredType,
    input: {
      name: string;
      annotations: string[];
      parameters: CapturedParameter[];
      returnType: string;
      bodyText: string;
      comment: string;
      line: number;
      character: number;
    }
  ): void {
    const mapping = input.annotations.find((text) => {
      const parsed = parseJavaAnnotation(text);
      return parsed !== null && HTTP_MAPPING_ANNOTATIONS.has(parsed.name);
    });
    const hidden =
      input.annotations.some((text) => text === "@Hidden" || text.startsWith("@Hidden(")) ||
      input.annotations.some(
        (text) => text.startsWith("@Operation(") && /hidden\s*=\s*true/.test(text)
      );

    owner.methods.push({
      name: input.name,
      arity: input.parameters.length,
      scope: this.currentScope(),
      comment: input.comment,
      annotations: input.annotations,
      parameters: input.parameters,
      returnType: input.returnType,
      bodyText: input.bodyText,
      line: input.line,
      character: input.character,
      mappingText: mapping,
      hidden,
    });
  }

  // ─── Finalisation ──────────────────────────────────────────────

  /**
   * Emit every endpoint and resolve deferred names. Must run once, after all
   * source files have been walked, because mappings can be inherited from types
   * declared in files that are parsed later.
   */
  finalizeAnalysis(): void {
    for (const declared of this.declaredTypes) {
      if (declared.isController) this.emitController(declared);
    }

    // Every stage can feed the others: specialising a class parses its body,
    // which can reference more types and name more superclasses, and resolving a
    // reference can build a class that was never walked eagerly. Repeat until
    // all three queues are empty.
    //
    // Within a pass the order matters. Inheritance runs before references
    // because merging copies schema object references, so a `$ref` inherited by
    // a child is the same object the reference pass later rewrites.
    for (let pass = 0; pass < 8; pass++) {
      this.resolveSpecializations();
      this.resolveInheritance();
      this.resolvePendingReferences();
      if (
        this.pendingSpecializations.length === 0
        && this.pendingExtends.length === 0
        && this.pendingReferences.length === 0
      ) {
        break;
      }
    }
  }

  /**
   * Drain the specialisation queue. Each pass can enqueue more work, because a
   * specialised class body may itself use parameterised types.
   */
  private resolveSpecializations(): void {
    // Bounded to keep a pathological or cyclic type graph from spinning.
    for (let pass = 0; pass < 32 && this.pendingSpecializations.length > 0; pass++) {
      const batch = this.pendingSpecializations;
      this.pendingSpecializations = [];
      for (const pending of batch) this.resolveSpecialization(pending);
    }
  }

  private emitController(controller: DeclaredType): void {
    const basePaths = this.resolveBasePaths(controller) ?? [""];
    const produces = this.resolveProduces(controller);
    const consumes = this.resolveConsumes(controller);

    for (const method of this.collectHandlerMethods(controller)) {
      if (method.hidden) continue;
      const mappingText = method.mappingText ?? this.inheritMappingText(controller, method);
      if (!mappingText) continue;
      const mapping = parseJavaAnnotation(mappingText);
      if (!mapping) continue;

      try {
        this.emitEndpoints(controller, method, mapping, basePaths, produces, consumes);
      } catch (error) {
        this.diagnostics.push({
          code: "SPRING_LISTENER_ADD_PATH_FAILED",
          severity: "error",
          message: `Failed to register endpoint: ${
            error instanceof Error ? error.message : String(error)
          }`,
          file: method.scope.filePath,
          line: method.line,
          character: method.character,
        });
      }
    }
  }

  /**
   * A controller handles its own methods plus mapped methods inherited from
   * superclasses and interfaces that it does not override.
   */
  private collectHandlerMethods(controller: DeclaredType): DeclaredMethod[] {
    const methods = [...controller.methods];
    const seen = new Set(methods.map((method) => `${method.name}/${method.arity}`));

    this.walkSuperTypes(controller, (declared) => {
      for (const method of declared.methods) {
        const key = `${method.name}/${method.arity}`;
        if (seen.has(key)) continue;
        if (!method.mappingText) continue;
        seen.add(key);
        methods.push(method);
      }
      return undefined;
    });

    return methods;
  }

  private resolveBasePaths(controller: DeclaredType): string[] | undefined {
    if (controller.basePaths.length > 0) return controller.basePaths;
    return this.walkSuperTypes(controller, (declared) =>
      declared.basePaths.length > 0 ? declared.basePaths : undefined
    );
  }

  private resolveProduces(controller: DeclaredType): string[] {
    if (controller.produces.length > 0) return controller.produces;
    return (
      this.walkSuperTypes(controller, (declared) =>
        declared.produces.length > 0 ? declared.produces : undefined
      ) ?? []
    );
  }

  private resolveConsumes(controller: DeclaredType): string[] {
    if (controller.consumes.length > 0) return controller.consumes;
    return (
      this.walkSuperTypes(controller, (declared) =>
        declared.consumes.length > 0 ? declared.consumes : undefined
      ) ?? []
    );
  }

  private resolveResponseStatus(
    controller: DeclaredType,
    method: DeclaredMethod
  ): { code: number; reason?: string } | undefined {
    const own = findAnnotation(method.annotations, "ResponseStatus");
    const ownToken = annotationValue(own, "value", "code");
    if (ownToken) {
      const code = resolveHttpStatusCode(ownToken);
      if (code) return { code, reason: annotationValue(own, "reason") };
    }
    if (controller.responseStatus) {
      const code = resolveHttpStatusCode(controller.responseStatus);
      if (code) return { code, reason: controller.responseStatusReason };
    }
    const inherited = this.walkSuperTypes(controller, (declared) =>
      declared.responseStatus ? declared : undefined
    );
    if (inherited?.responseStatus) {
      const code = resolveHttpStatusCode(inherited.responseStatus);
      if (code) return { code, reason: inherited.responseStatusReason };
    }
    return this.inferResponseEntityStatus(method);
  }

  /**
   * Spring's fluent ResponseEntity builders carry the effective HTTP status in
   * the return expression rather than in the method signature. Capture the
   * common static factories and status(HttpStatus.*) without attempting to
   * evaluate arbitrary Java code.
   */
  private inferResponseEntityStatus(method: DeclaredMethod): { code: number } | undefined {
    if (parseGenericType(method.returnType).outer !== "ResponseEntity") return undefined;

    // ANTLR's getText() drops hidden-channel tokens, so whitespace between
    // `return` and `ResponseEntity` never survives (`returnResponseEntity...`).
    // A `\b` boundary would fail there, so match the qualified call directly.
    const explicitStatus = /ResponseEntity\.status\(([^)]+)\)/.exec(method.bodyText)?.[1];
    if (explicitStatus) {
      const code = resolveHttpStatusCode(explicitStatus);
      if (code) return { code };
    }

    const factoryStatuses: Readonly<Record<string, number>> = {
      accepted: 202,
      badRequest: 400,
      created: 201,
      noContent: 204,
      notFound: 404,
      ok: 200,
    };
    for (const [factory, code] of Object.entries(factoryStatuses)) {
      if (new RegExp(`ResponseEntity\\.${factory}\\(`).test(method.bodyText)) return { code };
    }
    return undefined;
  }

  private inheritMappingText(controller: DeclaredType, method: DeclaredMethod): string | undefined {
    const inherited = this.findInheritedMethod(controller, method);
    return inherited?.mappingText;
  }

  private findInheritedMethod(
    controller: DeclaredType,
    method: DeclaredMethod
  ): DeclaredMethod | undefined {
    return this.walkSuperTypes(controller, (declared) =>
      declared.methods.find(
        (candidate) =>
          candidate.name === method.name &&
          candidate.arity === method.arity &&
          candidate.mappingText !== undefined
      )
    );
  }

  /**
   * Depth-first walk of superclass then interfaces, matching how Spring merges
   * annotations across a type hierarchy. Returns the first non-undefined result.
   */
  private walkSuperTypes<T>(
    start: DeclaredType,
    visit: (declared: DeclaredType) => T | undefined
  ): T | undefined {
    const seen = new Set<string>([start.qualifiedName]);
    const walk = (declared: DeclaredType): T | undefined => {
      for (const superType of declared.superTypes) {
        const resolved = this.resolveDeclaredType(superType, declared.scope);
        if (!resolved || seen.has(resolved.qualifiedName)) continue;
        seen.add(resolved.qualifiedName);
        const result = visit(resolved);
        if (result !== undefined) return result;
        const nested = walk(resolved);
        if (nested !== undefined) return nested;
      }
      return undefined;
    };
    return walk(start);
  }

  private emitEndpoints(
    controller: DeclaredType,
    method: DeclaredMethod,
    mapping: JavaAnnotation,
    basePaths: string[],
    classProduces: string[],
    classConsumes: string[]
  ): void {
    const methodPaths = mappingPaths(mapping);
    const httpMethods = mappingHttpMethods(mapping);
    const produces = mediaTypes(annotationValues(mapping, "produces"));
    const consumes = mediaTypes(annotationValues(mapping, "consumes"));
    const effectiveProduces = produces.length > 0 ? produces : classProduces;
    const effectiveConsumes = consumes.length > 0 ? consumes : classConsumes;
    const status = this.resolveResponseStatus(controller, method);

    const routes: Array<{ path: string; httpMethod: string }> = [];
    for (const basePath of basePaths) {
      for (const methodPath of methodPaths.length > 0 ? methodPaths : [""]) {
        for (const httpMethod of httpMethods) {
          routes.push({ path: joinPaths(basePath, methodPath), httpMethod });
        }
      }
    }

    const inherited = method.mappingText ? undefined : this.findInheritedMethod(controller, method);
    const discriminate = routes.length > 1;

    for (const route of routes) {
      const operation = this.buildOperation(
        controller,
        method,
        inherited,
        effectiveProduces,
        effectiveConsumes,
        status,
        route.path
      );
      const identity = this.createSourceIdentity(
        controller,
        method,
        discriminate ? `${route.httpMethod.toUpperCase()}:${route.path}` : undefined
      );

      this.openapi.addPath(route.httpMethod, route.path, operation);
      this.endpoints.push({
        id: identity.sourceKey,
        ...identity,
        path: route.path,
        method: route.httpMethod,
        description: operation.description,
        parameters: operation.parameters.map((parameter) => ({
          name: parameter.name,
          parameterType: parameter.in,
          type: parameter.schema.type ?? "object",
          in: parameter.in,
          schema: parameter.schema,
          required: parameter.required,
          description: parameter.description || undefined,
        })),
        responses: operation.responses,
        requestBody: operation.requestBody,
        group: controller.classComment || "",
        location: {
          filePath: method.scope.filePath,
          line: method.line,
          character: method.character,
        },
      });
    }
  }

  private buildOperation(
    controller: DeclaredType,
    method: DeclaredMethod,
    inherited: DeclaredMethod | undefined,
    produces: string[],
    consumes: string[],
    status: { code: number; reason?: string } | undefined,
    routePath: string
  ): OperationObject {
    const scope = method.scope;
    const statusCode = String(status?.code ?? 200);
    const responseMediaType = produces[0] ?? DEFAULT_MEDIA_TYPE;
    const operation: OperationObject = {
      summary: "",
      tags: [`api-J/${controller.classComment}`],
      description: "",
      parameters: [],
      responses: {
        [statusCode]: { description: status?.reason || httpStatusReason(status?.code ?? 200) },
      },
    };

    const annotations = inherited
      ? [...method.annotations, ...inherited.annotations]
      : method.annotations;
    // An implementing method usually has no Javadoc of its own; the interface it
    // inherits the mapping from is where the documentation lives.
    const comment = method.comment || inherited?.comment || "";
    this.applyOperationDocumentation(
      operation,
      annotations,
      { ...method, comment },
      statusCode,
      responseMediaType,
      scope
    );
    this.applyParameters(operation, method, inherited, scope, consumes, routePath);
    this.applyResponseSchema(operation, method, statusCode, responseMediaType, status?.code, scope);

    return operation;
  }

  private applyOperationDocumentation(
    operation: OperationObject,
    annotations: string[],
    method: DeclaredMethod,
    statusCode: string,
    responseMediaType: string,
    scope: SourceScope
  ): void {
    const springdocAnnotation = findAnnotation(annotations, "Operation");
    const swaggerAnnotation = findAnnotation(annotations, "ApiOperation");
    // Only take over the description when the annotation actually carries text,
    // otherwise a bare `@Operation(hidden = false)` would erase the Javadoc.
    const springdoc = annotationHas(springdocAnnotation, "summary", "description")
      ? springdocAnnotation
      : null;
    const swagger = annotationHas(swaggerAnnotation, "value", "notes", "response")
      ? swaggerAnnotation
      : null;

    if (springdoc) {
      const summary = annotationValue(springdoc, "summary") ?? "";
      operation.summary = summary;
      operation.description = annotationValue(springdoc, "description") ?? summary;
      return;
    }
    if (swagger) {
      const value = annotationValue(swagger, "value") ?? "";
      operation.summary = value;
      operation.description = annotationValue(swagger, "notes") ?? value;
      const response = annotationValue(swagger, "response");
      if (response) {
        const typeName = response.replace(/\.class$/, "");
        const referenced = this.referenceSchema(typeName, scope);
        const schema: SchemaObject =
          annotationValue(swagger, "responseContainer") === "List"
            ? { type: "array", items: referenced }
            : referenced;
        operation.responses[statusCode].content = { [responseMediaType]: { schema } };
      }
      return;
    }
    if (method.comment) {
      operation.summary = method.comment;
      operation.description = method.comment;
      return;
    }
    const generated = this.generateDescriptionFromMethodName(method.name);
    operation.summary = generated;
    operation.description = generated;
  }

  private applyParameters(
    operation: OperationObject,
    method: DeclaredMethod,
    inherited: DeclaredMethod | undefined,
    scope: SourceScope,
    consumes: string[],
    routePath: string
  ): void {
    const parts: Array<{ name: string; schema: SchemaObject; required: boolean }> = [];

    for (const [index, parameter] of method.parameters.entries()) {
      const annotations = parameter.annotations.length > 0
        ? parameter.annotations
        : inherited?.parameters[index]?.annotations ?? [];

      const pathVariable = findAnnotation(annotations, "PathVariable");
      const requestHeader = findAnnotation(annotations, "RequestHeader");
      const cookieValue = findAnnotation(annotations, "CookieValue");
      const requestParam = findAnnotation(annotations, "RequestParam");
      const requestPart = findAnnotation(annotations, "RequestPart");
      const requestBody = findAnnotation(annotations, "RequestBody");
      const modelAttribute = findAnnotation(annotations, "ModelAttribute");

      const { type: unwrappedType, wasOptional } = unwrapOptional(parameter.type);
      const isFile = isFileParameterType(unwrappedType);

      if (requestBody) {
        operation.requestBody = {
          required: annotationBoolean(requestBody, "required") ?? true,
          content: {
            [consumes[0] ?? DEFAULT_MEDIA_TYPE]: {
              schema: this.parseRequestBodySchema(parameter.type, scope),
            },
          },
        };
        continue;
      }

      if (requestPart || (isFile && !pathVariable && !requestHeader && !cookieValue)) {
        const source = requestPart ?? requestParam;
        parts.push({
          name: annotationValue(source, "name", "value") ?? parameter.name,
          schema: isFile
            ? this.fileSchema(unwrappedType)
            : this.parseRequestBodySchema(parameter.type, scope),
          required: !wasOptional && (annotationBoolean(source, "required") ?? true)
            && !annotationHas(source, "defaultValue"),
        });
        continue;
      }

      if (modelAttribute) continue;

      const parsedParameter = parseGenericType(unwrappedType);
      if (isSpringDataType(parsedParameter.outer, "Pageable")) {
        this.addPageableParameters(operation);
        continue;
      }
      if (pathVariable && isMapType(parsedParameter.outer) && parsedParameter.args.length === 2) {
        const valueSchema = this.parseParameterSchema(parsedParameter.args[1], scope, annotations);
        for (const name of pathVariableNames(routePath)) {
          operation.parameters.push({
            name,
            in: "path",
            schema: valueSchema,
            description: "",
            required: true,
          });
        }
        continue;
      }

      let location: ParameterObject["in"] | undefined;
      let springAnnotation: JavaAnnotation | null = null;
      if (pathVariable) {
        location = "path";
        springAnnotation = pathVariable;
      } else if (requestHeader) {
        location = "header";
        springAnnotation = requestHeader;
      } else if (cookieValue) {
        location = "cookie";
        springAnnotation = cookieValue;
      } else if (requestParam) {
        location = "query";
        springAnnotation = requestParam;
      } else {
        // Unannotated: Spring binds simple types as request parameters and
        // treats everything else as a model attribute or injected argument.
        const outer = parseGenericType(unwrappedType).outer;
        if (!JAVA_BASIC_TYPES.has(outer) && !this.isEnumType(outer, scope)) continue;
        location = "query";
      }

      const documentation = findAnnotation(annotations, "Parameter", "ApiParam");
      const documentedRequired = annotationBoolean(documentation, "required") === true;
      const description =
        annotationValue(documentation, "description") ?? annotationValue(documentation, "value") ?? "";
      const example = annotationValue(documentation, "example");

      // Spring defaults an annotated binding to required, but a `defaultValue`
      // or an `Optional` wrapper makes it optional. Unannotated simple params
      // are resolved with `required = false`.
      const springRequired = springAnnotation
        ? (annotationBoolean(springAnnotation, "required") ?? true)
          && !annotationHas(springAnnotation, "defaultValue")
          && !wasOptional
        : false;
      const required = location === "path" ? true : documentedRequired || springRequired;

      const schema = this.parseParameterSchema(parameter.type, scope, annotations);
      const defaultValue = annotationValue(springAnnotation, "defaultValue");
      if (defaultValue !== undefined) schema.default = coerceDefault(defaultValue, schema);

      const parameterObject: ParameterObject = {
        name: annotationValue(springAnnotation, "name", "value") ?? parameter.name,
        in: location,
        schema,
        description,
        required,
      };
      if (example) parameterObject.example = example;
      operation.parameters.push(parameterObject);
    }

    if (parts.length > 0) {
      const mediaType = consumes.find((entry) => entry.startsWith("multipart/")) ?? MULTIPART_MEDIA_TYPE;
      const schema: SchemaObject = { type: "object", properties: {} };
      for (const part of parts) {
        schema.properties![part.name] = part.schema;
        if (part.required) addRequired(schema, part.name);
      }
      operation.requestBody = { required: true, content: { [mediaType]: { schema } } };
    }
  }

  /** Add Spring Data's conventional pageable query bindings exactly once. */
  private addPageableParameters(operation: OperationObject): void {
    const add = (name: string, schema: SchemaObject) => {
      if (operation.parameters.some((parameter) => parameter.in === "query" && parameter.name === name)) return;
      operation.parameters.push({ name, in: "query", schema, description: "", required: false });
    };
    add("page", basicSchema("int"));
    add("size", basicSchema("int"));
    add("sort", { type: "array", items: basicSchema("String") });
  }

  private fileSchema(type: string): SchemaObject {
    const parsed = parseGenericType(type);
    if (parsed.isArray || (isCollectionType(parsed.outer) && parsed.args.length >= 1)) {
      return { type: "array", items: { ...BINARY_SCHEMA } };
    }
    return { ...BINARY_SCHEMA };
  }

  private isEnumType(typeName: string, scope: SourceScope): boolean {
    if (this.enumDefinitions.has(typeName)) return true;
    return this.resolveDeclaredType(typeName, scope)?.kind === "enum";
  }

  private applyResponseSchema(
    operation: OperationObject,
    method: DeclaredMethod,
    statusCode: string,
    responseMediaType: string,
    status: number | undefined,
    scope: SourceScope
  ): void {
    if (operation.responses[statusCode].content) return;
    if (status === 204 || status === 205 || status === 304) return;

    const returnType = method.returnType;
    if (returnType === "void" || returnType === "Void") return;
    if (returnType === "ResponseEntity<Void>" || returnType === "ResponseEntity<?>") return;

    const schema = this.parseResponseSchema(returnType, scope);
    if (schema) {
      operation.responses[statusCode].content = { [responseMediaType]: { schema } };
    }
  }

  /** Point every deferred `$ref` at the schema name its target type actually got. */
  private resolvePendingReferences(): void {
    const batch = this.pendingReferences;
    this.pendingReferences = [];

    for (const pending of batch) {
      const declared = this.resolveDeclaredType(pending.typeName, pending.scope);
      if (!declared) {
        // The `$ref` keeps its provisional name so the document stays readable,
        // but a dangling target is a real gap and must not pass silently.
        this.reportUnresolvedType(stripGenerics(pending.typeName), pending.scope, "missing");
        continue;
      }

      if (declared.kind === "enum") {
        delete pending.target.$ref;
        pending.target.type = "string";
        pending.target.enum = declared.enumValues ?? [];
        continue;
      }

      const schemaName = this.ensureSchema(declared);
      if (schemaName) {
        pending.target.$ref = `#/components/schemas/${schemaName}`;
        continue;
      }

      // Resolved to a declaration this analyzer cannot build a schema from, such
      // as an interface. The reference dangles just as badly as a missing type,
      // so it is reported rather than left between the two checks.
      this.reportUnresolvedType(stripGenerics(pending.typeName), pending.scope, "no-schema");
    }
  }

  resolveInheritance(): void {
    // Drained as a queue: specialising a parent parses its body, which can
    // declare further superclasses of its own.
    for (let pass = 0; pass < 32 && this.pendingExtends.length > 0; pass++) {
      const batch = this.pendingExtends;
      this.pendingExtends = [];
      for (const pending of batch) {
        const parentName = this.resolveExtendsTarget(pending);
        if (parentName) this.schemaParents.set(pending.childSchemaName, parentName);
      }
      this.resolveSpecializations();
    }
    this.mergeInheritedMembers();
  }

  /**
   * Schema name a child inherits its members from.
   *
   * A parameterised superclass is specialised first: merging the raw generic
   * class would bring `List<E>` across with `E` unbound, losing exactly the
   * payload type the child pinned down.
   */
  private resolveExtendsTarget(pending: PendingSchemaExtends): string | undefined {
    const declared = this.resolveDeclaredType(pending.parentTypeName, pending.scope);
    if (!declared) return pending.parentTypeName;
    if (
      pending.parentArgs.length > 0
      && declared.ctx
      && declared.typeParameters.length > 0
      && !pending.parentArgs.some(isUnconstrainedType)
    ) {
      return this.specializeDeclaredType(declared, declared.ctx, pending.parentArgs);
    }
    return this.ensureSchema(declared);
  }

  /** Copy inherited members down. Re-running is safe: the merge is idempotent. */
  private mergeInheritedMembers(): void {
    const schemas = this.openapi.openapi.components.schemas;
    const parents = this.schemaParents;

    const merge = (name: string, seen: Set<string>) => {
      const parentName = parents.get(name);
      if (!parentName || seen.has(name)) return;
      seen.add(name);
      merge(parentName, seen);
      const child = schemas[name];
      const parent = schemas[parentName];
      if (!child || !parent || !parent.properties) return;
      child.properties = { ...parent.properties, ...child.properties };
      if (Array.isArray(parent.required) && parent.required.length > 0) {
        const required = new Set<string>(child.required || []);
        parent.required.forEach((field: string) => required.add(field));
        child.required = [...required].filter((field: string) => child.properties[field]);
      }
    };
    [...parents.keys()].forEach((name) => merge(name, new Set()));
  }

  parseEnumValues(enumType: string): string[] {
    return this.enumDefinitions.get(enumType) ?? [];
  }

  // ─── Identity ──────────────────────────────────────────────────

  private createSourceIdentity(
    controller: DeclaredType,
    method: DeclaredMethod,
    routeDiscriminator?: string
  ): {
    sourceKey: string;
    operationId: string;
    controllerClass: string;
    javaMethod: string;
  } {
    const controllerClass = controller.qualifiedName;
    const parameterTypes = method.parameters.map((parameter) => eraseJavaType(parameter.type));
    const baseKey = `${controllerClass}#${method.name}(${parameterTypes.join(",")})`;
    const sourceKey = routeDiscriminator ? `${baseKey}@${routeDiscriminator}` : baseKey;
    const controllerName = controller.simpleName
      .replace(/Controller$/, "")
      .replace(/[^A-Za-z0-9_]/g, "_")
      .replace(/^./, (value) => value.toLowerCase());
    const hash = createHash("sha256").update(sourceKey).digest("hex").slice(0, 12);
    return {
      sourceKey,
      operationId: `${controllerName}_${method.name}_${hash}`,
      controllerClass,
      javaMethod: method.name,
    };
  }
}

// ─── Module-level helpers ────────────────────────────────────────

function eraseJavaType(type: string): string {
  let result = "";
  let depth = 0;
  for (const character of type) {
    if (character === "<") depth += 1;
    else if (character === ">") depth = Math.max(0, depth - 1);
    else if (depth === 0) result += character;
  }
  return result;
}

function stripGenerics(type: string): string {
  return eraseJavaType(type).trim();
}

/** Match both imported and fully-qualified Spring Data type names. */
function isSpringDataType(typeName: string, simpleName: string): boolean {
  return typeName === simpleName || typeName.endsWith(`.${simpleName}`);
}

/** Extract path variable identifiers, including `{id:\\d+}` style constraints. */
function pathVariableNames(path: string): string[] {
  const names: string[] = [];
  for (const match of path.matchAll(/\{([A-Za-z_$][\w$]*)(?::[^}]*)?\}/g)) {
    if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

/** Type variable names declared by a class, interface or record. */
function declaredTypeParameters(ctx: unknown): string[] {
  const holder = ctx as {
    typeParameters?(): { typeParameter(): Array<{ identifier(): { text: string } }> } | undefined;
  };
  const parameters = holder.typeParameters?.()?.typeParameter() ?? [];
  return parameters.map((parameter) => parameter.identifier().text);
}

/** Every type variable a type declares, in scope but bound to nothing. */
function unboundTypeVariables(declared: DeclaredType): ReadonlyMap<string, string | null> {
  return new Map(declared.typeParameters.map((parameter) => [parameter, null] as const));
}

/**
 * Substitute type variables in a type expression.
 *
 * An unbound variable becomes the wildcard `?`, so only the unknown position is
 * lost: `List<E>` stays an array even when `E` is unknown.
 */
function bindTypeVariables(
  typeText: string,
  typeVariables: ReadonlyMap<string, string | null> | undefined
): string {
  if (!typeVariables || typeVariables.size === 0) return typeText;
  return typeText.replace(/[A-Za-z_$][\w$]*/g, (token) => {
    if (!typeVariables.has(token)) return token;
    return typeVariables.get(token) ?? "?";
  });
}

/**
 * True for a type position whose type is unknown: an unbound type variable or a
 * Java wildcard. Both describe "some type", which is an unconstrained schema.
 */
function isUnconstrainedType(typeText: string): boolean {
  return typeText.trimStart().startsWith("?");
}

/**
 * Schema key for a parameterisation, e.g. `Result` + `List<OrderDto>` becomes
 * `Result_List_OrderDto`. Purely textual so the same type use always produces
 * the same key.
 */
function specializedSchemaName(base: string, args: string[]): string {
  const parts = [base, ...args].map((part) => part.replace(/[^A-Za-z0-9_]+/g, "_"));
  return parts
    .join("_")
    .replace(/_{2,}/g, "_")
    .replace(/_+$/, "");
}

/**
 * Apply the Jackson annotations that change whether and under what name a
 * property is serialised.
 */
function applyJacksonMember(annotations: readonly string[], draft: MemberDraft): void {
  const jsonIgnore = findAnnotation(annotations, "JsonIgnore");
  if (jsonIgnore && annotationBoolean(jsonIgnore, "value") !== false) {
    draft.ignored = true;
  }

  const jsonProperty = findAnnotation(annotations, "JsonProperty");
  if (jsonProperty) {
    const name = annotationValue(jsonProperty, "value");
    // `@JsonProperty` with no name only marks the property; it does not rename it.
    if (name && name !== "" && !name.includes("=")) draft.explicitName = name;
    if (annotationBoolean(jsonProperty, "required") === true) draft.required = true;
  }

  applyJsonFormat(annotations, draft.schema);
}

/**
 * `@JsonFormat` overrides how a value is written, so it can change both the
 * OpenAPI type and its format regardless of the declared Java type.
 */
function applyJsonFormat(annotations: readonly string[], schema: SchemaObject): void {
  const jsonFormat = findAnnotation(annotations, "JsonFormat");
  if (!jsonFormat) return;

  const shape = annotationValue(jsonFormat, "shape");
  const shapeName = shape?.slice(shape.lastIndexOf(".") + 1);
  if (shapeName === "STRING") {
    schema.type = "string";
    delete schema.format;
  } else if (shapeName === "NUMBER" || shapeName === "NUMBER_INT") {
    schema.type = "integer";
    schema.format = "int64";
  } else if (shapeName === "NUMBER_FLOAT") {
    schema.type = "number";
    delete schema.format;
  }

  const pattern = annotationValue(jsonFormat, "pattern");
  if (pattern && schema.type === "string") {
    const format = dateTimeFormatFromPattern(pattern);
    if (format) schema.format = format;
  }
}

/** Narrow a date/time pattern to the matching OpenAPI string format. */
function dateTimeFormatFromPattern(pattern: string): string | undefined {
  const hasTime = /[HhmsS]/.test(pattern);
  const hasDate = /[yYMd]/.test(pattern);
  if (hasDate && hasTime) return "date-time";
  if (hasDate) return "date";
  if (hasTime) return "time";
  return undefined;
}

/**
 * Write the collected members onto the schema under their wire names.
 *
 * An explicit `@JsonProperty` name wins over the class naming strategy, and a
 * name claimed twice keeps the first writer so output stays deterministic.
 */
function finalizeMembers(
  schema: SchemaObject,
  members: Map<string, MemberDraft>,
  naming: NamingStrategy
): void {
  for (const draft of members.values()) {
    if (draft.ignored) continue;
    const wireName = draft.explicitName ?? applyNamingStrategy(draft.javaName, naming);
    if (schema.properties![wireName]) continue;
    schema.properties![wireName] = draft.schema;
    if (draft.required) addRequired(schema, wireName);
  }
}

function joinPaths(basePath: string, methodPath: string): string {
  const joined = `${basePath}/${methodPath}`.replace(/\/{2,}/g, "/");
  if (!joined || joined === "/") return "/";
  const normalized = joined.startsWith("/") ? joined : `/${joined}`;
  return normalized.length > 1 ? normalized.replace(/\/$/, "") : normalized;
}

/**
 * Every path declared by a mapping annotation, in declaration order.
 * Handles both `@GetMapping("/a")` and `@GetMapping({"/a", "/b"})`.
 */
function mappingPaths(mapping: JavaAnnotation | null | undefined): string[] {
  if (!mapping) return [];
  return annotationValues(mapping, "value", "path").filter((value) => value.length > 0);
}

/** Every HTTP method a mapping annotation applies to. */
function mappingHttpMethods(mapping: JavaAnnotation): string[] {
  const implied = HTTP_MAPPING_ANNOTATIONS.get(mapping.name) ?? [];
  if (implied.length > 0) return implied;
  const declared = annotationValues(mapping, "method")
    .map(resolveRequestMethod)
    .filter((value): value is string => Boolean(value));
  return declared.length > 0 ? declared : ["get"];
}

function mediaTypes(tokens: string[]): string[] {
  return tokens.map(resolveMediaType).filter((value): value is string => Boolean(value));
}

function basicSchema(javaType: string): SchemaObject {
  const schema: SchemaObject = { type: mapJavaTypeToOpenApi(javaType) };
  const format = mapJavaTypeToOpenApiFormat(javaType);
  if (format) schema.format = format;
  return schema;
}

/**
 * `@DateTimeFormat` narrows a string to a concrete date/time format.
 * `@NumberFormat` has no OpenAPI counterpart and is intentionally ignored.
 */
function applyFormatAnnotations(schema: SchemaObject, annotations: string[]): SchemaObject {
  const dateTimeFormat = findAnnotation(annotations, "DateTimeFormat");
  if (!dateTimeFormat || schema.type !== "string") return schema;

  const iso = annotationValue(dateTimeFormat, "iso");
  if (iso) {
    const constant = iso.slice(iso.lastIndexOf(".") + 1);
    if (constant === "DATE") return { ...schema, format: "date" };
    if (constant === "TIME") return { ...schema, format: "time" };
    if (constant === "DATE_TIME") return { ...schema, format: "date-time" };
  }

  const pattern = annotationValue(dateTimeFormat, "pattern");
  if (pattern) {
    const hasTime = /[HhmsS]/.test(pattern);
    const hasDate = /[yYMd]/.test(pattern);
    if (hasDate && hasTime) return { ...schema, format: "date-time" };
    if (hasDate) return { ...schema, format: "date" };
    if (hasTime) return { ...schema, format: "time" };
  }
  return schema;
}

function coerceDefault(value: string, schema: SchemaObject): unknown {
  if (schema.type === "integer") {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? value : parsed;
  }
  if (schema.type === "number") {
    const parsed = Number.parseFloat(value);
    return Number.isNaN(parsed) ? value : parsed;
  }
  if (schema.type === "boolean") {
    if (value === "true") return true;
    if (value === "false") return false;
    return value;
  }
  if (schema.type === "array") {
    return value.split(",").map((entry) => entry.trim());
  }
  return value;
}

function isFileParameterType(type: string): boolean {
  const parsed = parseGenericType(type);
  if (isJavaFileType(parsed.outer)) return true;
  if (parsed.isArray && isJavaFileType(parsed.outer)) return true;
  if (isCollectionType(parsed.outer) && parsed.args.length >= 1) {
    return isJavaFileType(parseGenericType(parsed.args[0]).outer);
  }
  return false;
}

function addRequired(schema: SchemaObject, fieldName: string): void {
  schema.required ??= [];
  if (!schema.required.includes(fieldName)) schema.required.push(fieldName);
}

function pushToIndex<T>(index: Map<string, T[]>, key: string, value: T): void {
  const existing = index.get(key);
  if (existing) existing.push(value);
  else index.set(key, [value]);
}

function isStaticOrTransient(declaration: { text?: string; modifier?(): unknown[] }): boolean {
  const modifiers = (declaration.modifier?.() ?? []) as Array<{ text?: string }>;
  return modifiers.some((modifier) => modifier.text === "static" || modifier.text === "transient");
}

/**
 * Annotation texts attached to a declaration.
 *
 * Modifiers live on an ancestor rule rather than on the declaration itself, and
 * how far up depends on the declaration kind:
 *
 *   class method     methodDeclaration → memberDeclaration → classBodyDeclaration
 *   interface method interfaceCommonBodyDeclaration → interfaceMethodDeclaration
 *                    → interfaceMemberDeclaration → interfaceBodyDeclaration
 *   top-level type   classDeclaration → typeDeclaration
 *
 * Three levels covers all of them, and no ancestor within that range carries
 * modifiers belonging to a different declaration.
 */
function collectAnnotationTexts(ctx: unknown, maxLevels = 3): string[] {
  const texts: string[] = [];
  let node = ctx as { parent?: unknown; children?: unknown[] } | undefined;

  for (let level = 0; level < maxLevels; level++) {
    node = (node as { parent?: { children?: unknown[] } })?.parent as
      | { parent?: unknown; children?: unknown[] }
      | undefined;
    if (!node) break;
    for (const child of node.children ?? []) {
      const candidate = child as { constructor?: { name?: string }; text?: string };
      const name = candidate?.constructor?.name ?? "";
      if (!/Modifier(Context)?$/.test(name) && name !== "AnnotationContext") continue;
      const text = candidate.text ?? "";
      if (text.startsWith("@")) texts.push(text);
    }
  }
  return [...new Set(texts)];
}

/** Annotation texts declared directly on a class member (field/method). */
function collectMemberAnnotationTexts(declaration: {
  modifier?(): Array<{
    classOrInterfaceModifier?(): { annotation?(): { text: string } | undefined } | undefined;
  }>;
}): string[] {
  const texts: string[] = [];
  for (const modifier of declaration.modifier?.() ?? []) {
    const annotation = modifier.classOrInterfaceModifier?.()?.annotation?.();
    if (annotation?.text?.startsWith("@")) texts.push(annotation.text);
  }
  return texts;
}


