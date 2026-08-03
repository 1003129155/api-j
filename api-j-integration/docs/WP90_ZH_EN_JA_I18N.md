# WP90 — Chinese, English, and Japanese generation

## Goal

Make generated API test content deterministic in Simplified Chinese (`zh-CN`), English (`en-US`), or Japanese (`ja-JP`) across the IDE extension, headless CLI, and MCP workflow.

## Language policy

- `.api-testing/project.json` is the single project-level source of truth and stores `locale`.
- Supported values are exactly `zh-CN`, `en-US`, and `ja-JP`; legacy projects without `locale` use `zh-CN` to preserve existing behavior.
- JavaDoc and Swagger annotation text is source-owned content and is preserved verbatim.
- Method-name descriptions are generated in the configured locale only when source text is absent.
- `request.name` and `assertion.description` are authored by the calling AI according to the `draftLanguageInstruction` returned by MCP analysis.
- Missing assertion descriptions are filled deterministically in the generated test's stored locale during publication.
- HTTP methods, URLs, Java identifiers, parameter names, JSON paths, and schema property names are never translated.
- Approved filenames use `operationId` when available, so changing locale does not rename test files.

## Interfaces

CLI:

```text
api-j-cli analyze --project DIR --locale zh-CN|en-US|ja-JP
api-j-cli sync --project DIR --collection DIR --locale zh-CN|en-US|ja-JP
```

MCP:

- `analyze_spring_project.locale` accepts the same three values.
- Analysis and synchronization responses expose `locale` and `draftLanguageInstruction`.
- `create_api_test` stores the project locale with its local provenance record and returns a ready test.

VS Code/Kiro:

- `apiJ.locale` is a resource-scoped setting with the same three values.
- Generated project content follows `apiJ.locale`; runtime UI messages and static extension labels follow the IDE display language.
- English, Simplified Chinese, and Japanese are covered by both the runtime message catalog and extension localization bundles. Other IDE display languages fall back to English.

## Acceptance criteria

1. Unsupported locales fail with `API_J_LOCALE_INVALID`.
2. A method named `getUserProfile` with no documentation generates a locale-specific summary in all three languages.
3. Existing source documentation is not translated.
4. Project metadata persists the selected locale and later CLI/MCP calls reuse it.
5. Missing assertion descriptions compile to locale-specific text.
6. All analyzer, sync, MCP, runner, host-adapter, and i18n tests pass.
7. Runtime synchronization, test generation, API tree, documentation, and host-adapter messages follow the IDE display language in all three supported languages.
