const SENSITIVE_KEY = /authorization|proxy-authorization|cookie|set-cookie|token|secret|password|api[-_]?key/i;
const BEARER_VALUE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;

export function redactSensitive(value: unknown, key = ""): unknown {
  if (SENSITIVE_KEY.test(key)) return "[REDACTED]";
  if (typeof value === "string") return value.replace(BEARER_VALUE, "$1 [REDACTED]");
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, redactSensitive(child, childKey)]));
  }
  return value;
}

export function redactError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return String(redactSensitive(message)).slice(0, 2000);
}
