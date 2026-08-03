import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["out/**", "dist/**", "node_modules/**", "src/parser/JavaLexer.ts", "src/parser/JavaParser.ts", "src/parser/JavaParserListener.ts", "src/parser/JavaParserVisitor.ts"],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      // Phase 1: warn on explicit any; tighten to error once the remaining parser edge cases are resolved.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Allow non-null assertions in parser code that walks known ANTLR structures.
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  }
);
