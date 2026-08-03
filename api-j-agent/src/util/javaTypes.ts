/**
 * Canonical mapping of Java primitive/wrapper/common types to OpenAPI types.
 * Used by the Spring parser and schema generator.
 */
export const JAVA_TO_OPENAPI_TYPE: Readonly<Record<string, string>> = {
  // Primitives
  int: "integer",
  long: "integer",
  short: "integer",
  byte: "integer",
  float: "number",
  double: "number",
  boolean: "boolean",
  char: "string",
  // Wrappers
  Integer: "integer",
  Long: "integer",
  Short: "integer",
  Byte: "integer",
  Float: "number",
  Double: "number",
  Boolean: "boolean",
  Character: "string",
  // Common types
  String: "string",
  CharSequence: "string",
  BigDecimal: "number",
  BigInteger: "integer",
  Number: "number",
  UUID: "string",
  // Date/time
  LocalDateTime: "string",
  LocalDate: "string",
  LocalTime: "string",
  OffsetDateTime: "string",
  OffsetTime: "string",
  ZonedDateTime: "string",
  Instant: "string",
  Duration: "string",
  Period: "string",
  Year: "integer",
  YearMonth: "string",
  MonthDay: "string",
  Date: "string",
  Calendar: "string",
  Timestamp: "string",
  // Generic containers
  Object: "object",
  List: "array",
  Set: "array",
  Collection: "array",
  Iterable: "array",
  Map: "object",
  // Void
  void: "object",
  Void: "object",
};

/**
 * OpenAPI `format` hints for Java types.
 * Kept separate from the type map so a type can map to a format without
 * changing its OpenAPI type.
 */
export const JAVA_TO_OPENAPI_FORMAT: Readonly<Record<string, string>> = {
  // Integers
  int: "int32",
  Integer: "int32",
  short: "int32",
  Short: "int32",
  byte: "int32",
  Byte: "int32",
  long: "int64",
  Long: "int64",
  // Floating point
  float: "float",
  Float: "float",
  double: "double",
  Double: "double",
  // Date/time
  LocalDate: "date",
  LocalDateTime: "date-time",
  OffsetDateTime: "date-time",
  ZonedDateTime: "date-time",
  Instant: "date-time",
  Date: "date-time",
  Calendar: "date-time",
  Timestamp: "date-time",
  LocalTime: "time",
  OffsetTime: "time",
  // Other
  UUID: "uuid",
};

/** Spring/servlet types that carry an uploaded file rather than a value. */
export const JAVA_FILE_TYPES: ReadonlySet<string> = new Set([
  "MultipartFile",
  "Part",
  "FilePart",
  "File",
  "Resource",
]);

/** All type names considered basic (no $ref needed). */
export const JAVA_BASIC_TYPES: ReadonlySet<string> = new Set(Object.keys(JAVA_TO_OPENAPI_TYPE));

/**
 * Map a Java type name to its OpenAPI equivalent.
 * Returns "object" for unknown types (callers decide whether to use $ref).
 */
export function mapJavaTypeToOpenApi(javaType: string): string {
  return JAVA_TO_OPENAPI_TYPE[javaType] ?? "object";
}

/** Map a Java type name to its OpenAPI `format`, when one applies. */
export function mapJavaTypeToOpenApiFormat(javaType: string): string | undefined {
  return JAVA_TO_OPENAPI_FORMAT[javaType];
}

/** True when the type represents an uploaded file. */
export function isJavaFileType(javaType: string): boolean {
  return JAVA_FILE_TYPES.has(javaType);
}

/**
 * Guessed field layouts for conventional generic wrappers.
 *
 * This table is a fallback of last resort, used only when the wrapper class is
 * not present in the scanned source (typically because it comes from a jar
 * dependency). When the class *is* in the source, its declared fields and type
 * parameters are read directly, because a guess drops every sibling field the
 * real class has.
 */
export const WRAPPER_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ApiResponse: { code: "integer", message: "string", msg: "string", data: "T" },
  Result: { code: "integer", message: "string", msg: "string", data: "T" },
  R: { code: "integer", message: "string", msg: "string", data: "T" },
  Response: { code: "integer", message: "string", msg: "string", data: "T" },
  AjaxResult: { code: "integer", message: "string", msg: "string", data: "T" },
  CommonResult: { code: "integer", message: "string", msg: "string", data: "T" },
};

/**
 * Guessed wrapper fields for an undeclared generic wrapper name.
 * Returns a minimal fallback if the wrapper is not in the table.
 */
export function getWrapperFields(wrapperName: string): Readonly<Record<string, string>> {
  return WRAPPER_FIELDS[wrapperName] ?? { data: "T" };
}
