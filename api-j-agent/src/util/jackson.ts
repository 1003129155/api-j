/**
 * Jackson serialisation semantics that change the wire contract.
 *
 * A DTO's Java field names are not necessarily the names that appear in JSON.
 * Jackson renames, hides and reshapes properties, so a document generated from
 * field names alone is wrong for any project that uses these annotations.
 *
 * Deliberately not modelled here:
 *   `@JsonInclude`  — affects whether a null/empty value is written, which has
 *                     no OpenAPI counterpart. The property still exists.
 *   `@JsonAlias`    — accepted input aliases only; the output name is unchanged.
 *   `@JsonView`     — per-view projections cannot be expressed in one schema.
 * A naming strategy configured globally on the `ObjectMapper` (rather than with
 * `@JsonNaming`) is invisible in the source and therefore cannot be applied.
 */

/** Property naming strategies Jackson ships with. */
export type NamingStrategy =
  | "identity"
  | "snake_case"
  | "upper_snake_case"
  | "kebab-case"
  | "lower_dot_case"
  | "lowercase"
  | "UpperCamelCase";

const STRATEGY_ALIASES: Readonly<Record<string, NamingStrategy>> = {
  SnakeCaseStrategy: "snake_case",
  SNAKE_CASE: "snake_case",
  UpperSnakeCaseStrategy: "upper_snake_case",
  UPPER_SNAKE_CASE: "upper_snake_case",
  KebabCaseStrategy: "kebab-case",
  KEBAB_CASE: "kebab-case",
  LowerDotCaseStrategy: "lower_dot_case",
  LOWER_DOT_CASE: "lower_dot_case",
  LowerCaseStrategy: "lowercase",
  LOWER_CASE: "lowercase",
  UpperCamelCaseStrategy: "UpperCamelCase",
  UPPER_CAMEL_CASE: "UpperCamelCase",
  PascalCaseStrategy: "UpperCamelCase",
  LowerCamelCaseStrategy: "identity",
  LOWER_CAMEL_CASE: "identity",
};

/**
 * Resolve the strategy named by a `@JsonNaming` value.
 *
 * Accepts the forms that appear in source, e.g.
 * `PropertyNamingStrategies.SnakeCaseStrategy.class`, `SnakeCaseStrategy.class`
 * and the legacy `PropertyNamingStrategy.SNAKE_CASE`.
 */
export function resolveNamingStrategy(token: string | undefined): NamingStrategy {
  if (!token) return "identity";
  const parts = token.replace(/\.class$/, "").split(".");
  for (let index = parts.length - 1; index >= 0; index--) {
    const candidate = STRATEGY_ALIASES[parts[index]];
    if (candidate) return candidate;
  }
  return "identity";
}

/** Apply a naming strategy to a Java property name. */
export function applyNamingStrategy(name: string, strategy: NamingStrategy): string {
  switch (strategy) {
    case "snake_case":
      return toSnakeCase(name);
    case "upper_snake_case":
      return toSnakeCase(name).toUpperCase();
    case "kebab-case":
      return toLowerCaseWithSeparator(name, "-");
    case "lower_dot_case":
      return toLowerCaseWithSeparator(name, ".");
    case "lowercase":
      return name.toLowerCase();
    case "UpperCamelCase":
      return name.length > 0 ? name[0].toUpperCase() + name.slice(1) : name;
    case "identity":
    default:
      return name;
  }
}

/**
 * Port of Jackson's `SnakeCaseStrategy.translate`.
 *
 * An underscore is inserted before an upper-case character unless the previous
 * character was itself translated, so `orderID` becomes `order_id` rather than
 * `order_i_d`.
 */
function toSnakeCase(input: string): string {
  let result = "";
  let previousTranslated = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    // A leading underscore is dropped, matching Jackson.
    if (index === 0 && character === "_") continue;
    if (isUpperCase(character)) {
      if (!previousTranslated && result.length > 0 && !result.endsWith("_")) result += "_";
      result += character.toLowerCase();
      previousTranslated = true;
    } else {
      result += character;
      previousTranslated = false;
    }
  }
  return result.length > 0 ? result : input;
}

/**
 * Port of Jackson's `translateLowerCaseWithSeparator`, used by the kebab-case
 * and lower-dot-case strategies. In a run of upper-case letters the last one
 * starts a new word, so `parseURLPath` becomes `parse-url-path`.
 */
function toLowerCaseWithSeparator(input: string, separator: string): string {
  if (input.length === 0) return input;
  let result = "";
  let upperCount = 0;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    const lower = character.toLowerCase();
    if (lower === character) {
      if (upperCount > 1) {
        result = `${result.slice(0, -1)}${separator}${result.slice(-1)}`;
      }
      upperCount = 0;
    } else {
      if (upperCount === 0 && index > 0) result += separator;
      upperCount++;
    }
    result += lower;
  }
  return result;
}

function isUpperCase(character: string): boolean {
  return character !== character.toLowerCase() && character === character.toUpperCase();
}

/**
 * Derive the Java property name an accessor exposes.
 *
 * Returns undefined when the method is not a getter. Mirrors Jackson's default
 * (non-standard-bean) name mangling, which lower-cases a leading run of
 * upper-case characters: `getURL` exposes `url`.
 */
export function accessorPropertyName(
  methodName: string,
  returnsBoolean: boolean
): string | undefined {
  if (methodName === "getClass") return undefined;
  let remainder: string | undefined;
  if (methodName.startsWith("get") && methodName.length > 3) {
    remainder = methodName.slice(3);
  } else if (returnsBoolean && methodName.startsWith("is") && methodName.length > 2) {
    remainder = methodName.slice(2);
  }
  if (remainder === undefined) return undefined;
  if (!/^[A-Z_$]/.test(remainder)) return undefined;
  return mangleAccessorName(remainder);
}

function mangleAccessorName(remainder: string): string {
  let index = 0;
  let result = "";
  while (index < remainder.length && isUpperCase(remainder[index])) {
    result += remainder[index].toLowerCase();
    index++;
  }
  return result + remainder.slice(index);
}
