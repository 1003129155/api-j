---
name: api-j-test-workflow
description: Run the CLI-first api-J workflow for local Spring MVC API analysis, OpenCollection synchronization, immediate test generation, execution, cancellation, and redacted reporting. Use when asked to analyze a Spring project, generate API tests, update a local API collection, or run API tests through api-J MCP tools.
---

# api-J Test Workflow

Keep source, collections, credentials, execution, and reports local. Generated tests are published immediately; there is no separate draft-approval step.

## Workflow

1. For the normal incremental path, call `plan_api_workspace_sync` directly with `projectPath`, `collectionPath`, and an optional `locale`. Use `analyze_spring_project` separately only when detailed diagnostics or the OpenAPI resource is explicitly needed.
2. Summarize created, updated, orphaned, and conflicting operations from the compact plan.
3. Ask the user to confirm before applying workspace changes. Collect an explicit `local` or `generated` decision for every conflict; never infer conflict decisions.
4. For standard contract coverage, pass `contractDrafts` to `apply_api_workspace_sync`. Each item needs only an `operationId` and exceptional `parameterValues`; api-J generates request examples plus status, schema, required-field, and applicable boundary assertions locally.
5. If the collection is already synchronized, call `create_api_test` with `analysisId`, `operationId`, `preset: "contract"`, and only necessary `parameterValues`.
6. Use a full custom `test` in `create_api_test` only for business semantics that cannot be derived from the contract. Cover applicable `status`, `schema`, `required`, `boundary`, and `auth-failure` categories.
7. Write custom names and assertion descriptions in the analysis locale while preserving HTTP methods, URLs, Java identifiers, parameter names, and JSON field names. Use `{{variableName}}` for credentials. Never add prompts, model reasoning, tokens, cookies, passwords, or literal secrets.
8. Run a returned `testId` with `run_api_tests`, `waitForCompletionMs`, and the appropriate `environmentId` (use `"local"` by default; if the user specifies a target environment like dev/staging/production, use that name instead). The environment resolves `{{baseUrl}}` and other variables in request templates. If it remains active, poll compact `get_test_run`; request `includeEvents` only for debugging or cancellation coordination.
9. Report terminal status, request and assertion totals, failures, and the local report path without reproducing credentials.

## Guardrails

- Generated test files do not require a second human approval.
- Do not run production targets, non-local environments, or potentially destructive POST/PUT/PATCH/DELETE requests without separate explicit user confirmation.
- Do not call apply, custom test-write, run, or cancel tools as if they were read-only operations.
- Treat validation errors as design errors. Correct the test and submit a new valid version; do not weaken validation.
- Preserve user-authored assertions and scripts when synchronizing generated API structure.
