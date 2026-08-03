/**
 * Recursive Java generic type parser.
 *
 * Handles arbitrarily nested generics like:
 *   "Result<Page<List<UserVO>>>"  → { outer: "Result", args: ["Page<List<UserVO>>"] }
 *   "Map<String, List<User>>"    → { outer: "Map",    args: ["String", "List<User>"] }
 *   "List<User>"                 → { outer: "List",   args: ["User"] }
 *   "String"                     → { outer: "String", args: [] }
 *   "String[]"                   → { outer: "String", args: [], isArray: true }
 *
 * Design principle: simple types pass through unchanged.
 * Only activates when '<' is actually present in the string.
 */

export interface ParsedGenericType {
  /** The raw outer type name (e.g. "List", "Map", "Result") */
  outer: string;
  /** Generic type arguments, preserving nested angle brackets */
  args: string[];
  /** Whether the type ends with [] (array suffix) */
  isArray: boolean;
}

/**
 * Parse a Java type string into its outer name and generic arguments.
 *
 * For non-generic types, returns { outer: type, args: [], isArray: false }.
 * This function never throws — malformed input returns best-effort result.
 */
export function parseGenericType(type: string): ParsedGenericType {
  const trimmed = type.trim();

  // Handle array suffix first: "User[]" or "List<User>[]"
  const isArray = trimmed.endsWith("[]");
  const base = isArray ? trimmed.slice(0, -2) : trimmed;

  // No generics — simple type
  const openIndex = base.indexOf("<");
  if (openIndex === -1) {
    return { outer: base, args: [], isArray };
  }

  // Must end with '>' for valid generics
  if (!base.endsWith(">")) {
    // Malformed — treat as simple type
    return { outer: base, args: [], isArray };
  }

  const outer = base.slice(0, openIndex);
  const argsString = base.slice(openIndex + 1, -1); // strip outer < and >
  const args = splitTopLevelArgs(argsString);

  return { outer, args, isArray };
}

/**
 * Split comma-separated generic arguments respecting nested angle brackets.
 *
 * "String, List<User>"  → ["String", "List<User>"]
 * "Page<List<UserVO>>"  → ["Page<List<UserVO>>"]
 */
function splitTopLevelArgs(argsString: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";

  for (const char of argsString) {
    if (char === "<") {
      depth++;
      current += char;
    } else if (char === ">") {
      depth--;
      current += char;
    } else if (char === "," && depth === 0) {
      args.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  if (current.trim()) {
    args.push(current.trim());
  }

  return args;
}

const COLLECTION_TYPES: ReadonlySet<string> = new Set([
  "List",
  "Set",
  "Collection",
  "Iterable",
  "Queue",
  "Deque",
  "SortedSet",
  "NavigableSet",
  "ArrayList",
  "LinkedList",
  "HashSet",
  "LinkedHashSet",
  "TreeSet",
  "Stream",
]);

const MAP_TYPES: ReadonlySet<string> = new Set([
  "Map",
  "SortedMap",
  "NavigableMap",
  "HashMap",
  "LinkedHashMap",
  "TreeMap",
  "ConcurrentHashMap",
  "MultiValueMap",
  "LinkedMultiValueMap",
]);

/** Container types that wrap a single value and should be unwrapped. */
const WRAPPER_TYPES: ReadonlySet<string> = new Set([
  "Optional",
  "OptionalInt",
  "OptionalLong",
  "OptionalDouble",
]);

/**
 * Check if a type string is a collection type (List/Set/Collection and friends).
 */
export function isCollectionType(outer: string): boolean {
  return COLLECTION_TYPES.has(outer);
}

/**
 * Check if a type string is a Map type.
 */
export function isMapType(outer: string): boolean {
  return MAP_TYPES.has(outer);
}

/**
 * Check if a type is a single-value wrapper such as `Optional<T>`.
 */
export function isOptionalType(outer: string): boolean {
  return WRAPPER_TYPES.has(outer);
}

/**
 * Strip `Optional<...>` wrappers, returning the inner type text.
 * `Optional<String>` → `String`; `String` → `String`.
 */
export function unwrapOptional(type: string): { type: string; wasOptional: boolean } {
  const parsed = parseGenericType(type);
  if (!parsed.isArray && isOptionalType(parsed.outer)) {
    if (parsed.args.length === 1) {
      const inner = unwrapOptional(parsed.args[0]);
      return { type: inner.type, wasOptional: true };
    }
    // OptionalInt / OptionalLong / OptionalDouble carry the type in the name.
    const primitive = parsed.outer.replace(/^Optional/, "");
    return { type: primitive === "" ? "Object" : primitive.toLowerCase(), wasOptional: true };
  }
  return { type, wasOptional: false };
}
