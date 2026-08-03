/**
 * Structured reader for Java annotation source text.
 *
 * The ANTLR `.text` of an annotation is a concatenation of token texts, so all
 * whitespace *between* tokens is already gone while string literals keep their
 * contents intact:
 *
 *   `@GetMapping({"/users", "/v2/users"})` → `@GetMapping({"/users","/v2/users"})`
 *
 * Reading those values with ad-hoc regexes breaks as soon as an element value is
 * an array, holds a constant reference, or contains a comma inside a literal.
 * This module parses the argument list once and exposes every element as a list
 * of scalars, which is what the Spring listener needs for paths, HTTP methods,
 * media types, status codes and default values.
 */

export interface JavaAnnotation {
  /** Simple annotation name without the leading `@` (e.g. `GetMapping`). */
  name: string;
  /** Original annotation text. */
  text: string;
  /**
   * Element values keyed by element name. A single positional value is stored
   * under `value`, matching Java's own shorthand rule.
   */
  elements: Map<string, string[]>;
}

/**
 * Parse an annotation's source text. Returns `null` when the text is not an
 * annotation. Never throws: malformed input degrades to fewer elements.
 */
export function parseJavaAnnotation(text: string): JavaAnnotation | null {
  const trimmed = text.trim();
  const nameMatch = /^@\s*([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)/.exec(trimmed);
  if (!nameMatch) return null;

  const qualified = nameMatch[1].replace(/\s+/g, "");
  const name = qualified.slice(qualified.lastIndexOf(".") + 1);
  const elements = new Map<string, string[]>();
  const rest = trimmed.slice(nameMatch[0].length).trimStart();

  if (rest.startsWith("(")) {
    const inner = extractBalanced(rest, "(", ")");
    if (inner !== null) {
      for (const part of splitTopLevel(inner, ",")) {
        const assignment = /^([A-Za-z_$][\w$]*)\s*=(?!=)/.exec(part);
        const key = assignment ? assignment[1] : "value";
        const raw = assignment ? part.slice(assignment[0].length) : part;
        elements.set(key, parseValueList(raw));
      }
    }
  }

  return { name, text: trimmed, elements };
}

/** Read the first matching element as a list of scalars. */
export function annotationValues(
  annotation: JavaAnnotation | null | undefined,
  ...keys: string[]
): string[] {
  if (!annotation) return [];
  for (const key of keys) {
    const values = annotation.elements.get(key);
    if (values && values.length > 0) return values;
  }
  return [];
}

/** Read the first matching element as a single scalar. */
export function annotationValue(
  annotation: JavaAnnotation | null | undefined,
  ...keys: string[]
): string | undefined {
  return annotationValues(annotation, ...keys)[0];
}

/** Read a boolean element. Returns undefined when the element is absent. */
export function annotationBoolean(
  annotation: JavaAnnotation | null | undefined,
  ...keys: string[]
): boolean | undefined {
  const value = annotationValue(annotation, ...keys);
  if (value === undefined) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

/** True when the element is present at all, regardless of its value. */
export function annotationHas(
  annotation: JavaAnnotation | null | undefined,
  ...keys: string[]
): boolean {
  if (!annotation) return false;
  return keys.some((key) => annotation.elements.has(key));
}

/** Find the first annotation with one of the given simple names. */
export function findAnnotation(
  annotations: readonly string[],
  ...names: string[]
): JavaAnnotation | null {
  for (const text of annotations) {
    const parsed = parseJavaAnnotation(text);
    if (parsed && names.includes(parsed.name)) return parsed;
  }
  return null;
}

/**
 * Split a run of concatenated annotations into individual annotation texts.
 *
 * Record components arrive as one blob (`@NotBlank@Schema(example="a,b")String x`),
 * so argument lists are matched with balanced parentheses rather than a
 * non-greedy regex, which would truncate on the first `)` inside a literal.
 */
export function splitAnnotationRun(text: string): string[] {
  const annotations: string[] = [];
  const namePattern = /@\s*[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*/g;
  let match: RegExpExecArray | null;

  while ((match = namePattern.exec(text)) !== null) {
    const start = match.index;
    let end = start + match[0].length;
    const rest = text.slice(end);
    const leadingSpace = rest.length - rest.trimStart().length;
    if (rest.trimStart().startsWith("(")) {
      const args = extractBalanced(rest.trimStart(), "(", ")");
      if (args !== null) end += leadingSpace + args.length + 2;
    }
    annotations.push(text.slice(start, end));
    namePattern.lastIndex = end;
  }
  return annotations;
}

// ─── Spring constant tables ────────────────────────────────────────

/** `MediaType.*_VALUE` constants to their media type strings. */
const MEDIA_TYPE_CONSTANTS: Readonly<Record<string, string>> = {
  ALL_VALUE: "*/*",
  APPLICATION_ATOM_XML_VALUE: "application/atom+xml",
  APPLICATION_CBOR_VALUE: "application/cbor",
  APPLICATION_FORM_URLENCODED_VALUE: "application/x-www-form-urlencoded",
  APPLICATION_JSON_VALUE: "application/json",
  APPLICATION_JSON_UTF8_VALUE: "application/json;charset=UTF-8",
  APPLICATION_NDJSON_VALUE: "application/x-ndjson",
  APPLICATION_OCTET_STREAM_VALUE: "application/octet-stream",
  APPLICATION_PDF_VALUE: "application/pdf",
  APPLICATION_PROBLEM_JSON_VALUE: "application/problem+json",
  APPLICATION_PROBLEM_XML_VALUE: "application/problem+xml",
  APPLICATION_RSS_XML_VALUE: "application/rss+xml",
  APPLICATION_STREAM_JSON_VALUE: "application/stream+json",
  APPLICATION_XHTML_XML_VALUE: "application/xhtml+xml",
  APPLICATION_XML_VALUE: "application/xml",
  IMAGE_GIF_VALUE: "image/gif",
  IMAGE_JPEG_VALUE: "image/jpeg",
  IMAGE_PNG_VALUE: "image/png",
  MULTIPART_FORM_DATA_VALUE: "multipart/form-data",
  MULTIPART_MIXED_VALUE: "multipart/mixed",
  MULTIPART_RELATED_VALUE: "multipart/related",
  TEXT_EVENT_STREAM_VALUE: "text/event-stream",
  TEXT_HTML_VALUE: "text/html",
  TEXT_MARKDOWN_VALUE: "text/markdown",
  TEXT_PLAIN_VALUE: "text/plain",
  TEXT_XML_VALUE: "text/xml",
};

/**
 * Resolve a `consumes`/`produces` scalar to a media type string.
 * Accepts literals (`"application/xml"`) and constants (`MediaType.APPLICATION_XML_VALUE`).
 */
export function resolveMediaType(token: string): string | undefined {
  const value = token.trim();
  if (!value) return undefined;
  if (value.includes("/")) return value;
  const constant = value.slice(value.lastIndexOf(".") + 1);
  return MEDIA_TYPE_CONSTANTS[constant];
}

/** `HttpStatus` constant names to numeric status codes. */
const HTTP_STATUS_CODES: Readonly<Record<string, number>> = {
  CONTINUE: 100,
  SWITCHING_PROTOCOLS: 101,
  PROCESSING: 102,
  OK: 200,
  CREATED: 201,
  ACCEPTED: 202,
  NON_AUTHORITATIVE_INFORMATION: 203,
  NO_CONTENT: 204,
  RESET_CONTENT: 205,
  PARTIAL_CONTENT: 206,
  MULTI_STATUS: 207,
  ALREADY_REPORTED: 208,
  IM_USED: 226,
  MULTIPLE_CHOICES: 300,
  MOVED_PERMANENTLY: 301,
  FOUND: 302,
  SEE_OTHER: 303,
  NOT_MODIFIED: 304,
  TEMPORARY_REDIRECT: 307,
  PERMANENT_REDIRECT: 308,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  NOT_ACCEPTABLE: 406,
  PROXY_AUTHENTICATION_REQUIRED: 407,
  REQUEST_TIMEOUT: 408,
  CONFLICT: 409,
  GONE: 410,
  LENGTH_REQUIRED: 411,
  PRECONDITION_FAILED: 412,
  PAYLOAD_TOO_LARGE: 413,
  URI_TOO_LONG: 414,
  UNSUPPORTED_MEDIA_TYPE: 415,
  REQUESTED_RANGE_NOT_SATISFIABLE: 416,
  EXPECTATION_FAILED: 417,
  I_AM_A_TEAPOT: 418,
  UNPROCESSABLE_ENTITY: 422,
  LOCKED: 423,
  FAILED_DEPENDENCY: 424,
  TOO_EARLY: 425,
  UPGRADE_REQUIRED: 426,
  PRECONDITION_REQUIRED: 428,
  TOO_MANY_REQUESTS: 429,
  REQUEST_HEADER_FIELDS_TOO_LARGE: 431,
  UNAVAILABLE_FOR_LEGAL_REASONS: 451,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
  HTTP_VERSION_NOT_SUPPORTED: 505,
  VARIANT_ALSO_NEGOTIATES: 506,
  INSUFFICIENT_STORAGE: 507,
  LOOP_DETECTED: 508,
  BANDWIDTH_LIMIT_EXCEEDED: 509,
  NOT_EXTENDED: 510,
  NETWORK_AUTHENTICATION_REQUIRED: 511,
};

const HTTP_STATUS_REASONS: Readonly<Record<number, string>> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  422: "Unprocessable Entity",
  500: "Internal Server Error",
};

/**
 * Resolve an `@ResponseStatus` scalar to a numeric code.
 * Accepts `HttpStatus.CREATED`, `CREATED` and `201`.
 */
export function resolveHttpStatusCode(token: string): number | undefined {
  const value = token.trim();
  if (!value) return undefined;
  if (/^\d{3}$/.test(value)) return Number(value);
  const constant = value.slice(value.lastIndexOf(".") + 1);
  return HTTP_STATUS_CODES[constant];
}

/** Standard reason phrase for a status code, defaulting to `OK`. */
export function httpStatusReason(code: number): string {
  return HTTP_STATUS_REASONS[code] ?? "OK";
}

const REQUEST_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"]);

/** Resolve a `RequestMethod.GET` style scalar to a lowercase HTTP method. */
export function resolveRequestMethod(token: string): string | undefined {
  const value = token.trim();
  if (!value) return undefined;
  const constant = value.slice(value.lastIndexOf(".") + 1).toUpperCase();
  return REQUEST_METHODS.has(constant) ? constant.toLowerCase() : undefined;
}

// ─── Scalar / list parsing ─────────────────────────────────────────

function parseValueList(raw: string): string[] {
  const value = raw.trim();
  if (value.startsWith("{") && value.endsWith("}")) {
    return splitTopLevel(value.slice(1, -1), ",")
      .map(parseScalar)
      .filter((entry) => entry.length > 0);
  }
  const scalar = parseScalar(value);
  return scalar.length > 0 ? [scalar] : [];
}

/**
 * Unwrap a scalar element value.
 *
 * String literals lose their quotes and escapes; a chain of concatenated
 * literals is joined. Anything else (constant references, numbers, class
 * literals, nested annotations) is returned verbatim so callers can resolve it.
 */
function parseScalar(raw: string): string {
  const value = raw.trim();
  if (!value) return "";

  const segments = splitTopLevel(value, "+").map((segment) => segment.trim());
  if (segments.length > 1 && segments.every(isStringLiteral)) {
    return segments.map(unquote).join("");
  }
  return isStringLiteral(value) ? unquote(value) : value;
}

function isStringLiteral(value: string): boolean {
  return value.length >= 2 && value.startsWith('"') && value.endsWith('"');
}

function unquote(literal: string): string {
  const body = literal.slice(1, -1);
  return body.replace(/\\(["'\\nrtbf0])/g, (_match, character: string) => {
    switch (character) {
      case "n": return "\n";
      case "r": return "\r";
      case "t": return "\t";
      case "b": return "\b";
      case "f": return "\f";
      case "0": return "\0";
      default: return character;
    }
  });
}

/**
 * Return the content between the first `open` and its matching `close`,
 * ignoring delimiters inside string and character literals.
 */
function extractBalanced(text: string, open: string, close: string): string | null {
  if (text[0] !== open) return null;
  let depth = 0;
  const scanner = new LiteralScanner();
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (scanner.consume(character)) continue;
    if (character === open) depth++;
    else if (character === close) {
      depth--;
      if (depth === 0) return text.slice(1, index);
    }
  }
  return null;
}

/** Split on a separator that appears outside of literals and nested brackets. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  const scanner = new LiteralScanner();
  let depth = 0;
  let current = "";

  for (const character of text) {
    if (scanner.consume(character)) {
      current += character;
      continue;
    }
    if (character === "(" || character === "{" || character === "[") depth++;
    else if (character === ")" || character === "}" || character === "]") depth--;

    if (character === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** Tracks whether the scanner is currently inside a string or char literal. */
class LiteralScanner {
  private inString = false;
  private inChar = false;
  private escaped = false;

  /** Returns true when the character is part of a literal and must not be interpreted. */
  consume(character: string): boolean {
    if (this.escaped) {
      this.escaped = false;
      return true;
    }
    if (character === "\\" && (this.inString || this.inChar)) {
      this.escaped = true;
      return true;
    }
    if (this.inString) {
      if (character === '"') this.inString = false;
      return true;
    }
    if (this.inChar) {
      if (character === "'") this.inChar = false;
      return true;
    }
    if (character === '"') {
      this.inString = true;
      return true;
    }
    if (character === "'") {
      this.inChar = true;
      return true;
    }
    return false;
  }
}
