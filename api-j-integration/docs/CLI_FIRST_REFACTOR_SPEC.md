# api-J CLI-first Refactor Specification

Status: approved for implementation on 2026-08-02.

## 1. Objective

Installing the api-J VSIX must provide every non-visual product capability. The
desktop application is an optional human client and must not be required for
MCP, AI-authored test execution, CI, or report generation.

The Spring project contains one authoritative collection and one authoritative
internal state directory:

```text
project/
|- api-tests/                 # OpenCollection files used by GUI and CLI
|  |- opencollection.yml
|  |- environments/
|  `- requests/
`- .api-testing/              # api-J private state, generated-test provenance, reports and locks
   |- project.json
   |- sync-state.json
   |- generated-tests/
   |- reports/
   `- locks/
```

The GUI and CLI are clients of these files. Neither owns a separate copy.

## 2. Deliverable model

### VSIX (primary product)

The VSIX contains one self-contained Windows x64 executable named
`api-j-cli.exe`. It does not require a global Node.js installation.

The executable exposes:

- `api-j-cli mcp` - newline-delimited stdio MCP server;
- `api-j-cli analyze` - local Spring analysis;
- `api-j-cli sync` - read-only preview or confirmed synchronization;
- `create_api_test` MCP tool - validated API tests that are published immediately;
- `api-j-cli run` - blocking headless local request/directory/collection
  execution, with Ctrl+C cancellation in an interactive terminal;
- `api-j-cli --help|--version` - stable discovery and diagnostics.

The extension contributes the CLI directory to new VS Code/Kiro integrated
terminals without changing the machine-wide `PATH`. MCP host registration uses
the same executable with the `mcp` subcommand.

### Desktop (optional product)

The portable desktop executable is distributed separately. It may open and
edit the same collection and display reports, but it is not
packaged in the VSIX and is never launched by MCP or the CLI.

### Standalone CLI (optional future artifact)

CI may receive the identical executable in a ZIP. This is not a prerequisite
for IDE users and does not introduce an installer.

## 3. Execution architecture

`run_api_tests`, `get_test_run`, and `cancel_test_run` use an in-process
`LocalApiRunner` owned by the MCP server. They must not use Electron, named
pipes, bridge credentials, a renderer, or shell command construction.

Direct CLI runs are deliberately blocking and do not create a daemon. MCP owns
the non-blocking run lifecycle and exposes status/cancellation while its stdio
server process is alive.

Direct terminal commands and MCP tools share the same parser, synchronization
core, draft validation, runner, assertions, redaction, and report writer.

CLI child-process launches, where required by a host, use explicit argument
arrays, `shell=false`, piped stdio, and a hidden Windows process. Human terminal
execution remains visible and supports Ctrl+C.

## 4. State and compatibility

- `api-tests` is the only runnable OpenCollection tree.
- Project-level `.api-testing` is the only location for sync state, generated-test provenance,
  reports, and future lock files.
- New writes use the canonical project-level location.
- Legacy `.api-testing/drafts`, `api-tests/.api-j/drafts`, and
  `api-tests/.api-testing/reports` remain readable during migration; existing
  user data is not deleted automatically.
- MCP-generated API tests are validated and published immediately; no separate test-file approval is required.
- Production, non-local, and potentially destructive executions still require explicit user confirmation.
- Path authorization, canonical-path checks, secret rejection, report
  redaction, atomic writes, stale-plan protection, and conflict decisions stay
  enforced.

## 5. Removed runtime surface

The primary package removes:

- the desktop executable from the VSIX;
- `api-j-bridge.cjs`;
- desktop lazy-start arguments and executable discovery;
- named-pipe/HMAC bridge credentials;
- bridge-only startup and packaging scripts;
- release checks that require the desktop artifact to be inside the VSIX.

The optional desktop source and its human runner are retained as a separate
product; removal from the VSIX is not deletion of the GUI project.

## 6. CLI contracts

Commands return exit code `0` on success and non-zero on validation, execution,
or assertion failure. `--json` writes exactly one JSON value to stdout;
diagnostics go to stderr. Paths may be absolute or relative to the current
working directory and are canonicalized before access.

Representative commands:

```powershell
api-j-cli analyze --project . --json
api-j-cli sync --project . --collection api-tests --json
api-j-cli sync --project . --collection api-tests --apply --json
api-j-cli run --collection api-tests --request requests/get-users.yml --environment local --json
api-j-cli mcp --authorized-roots <file> --data-directory <directory>
```

Destructive collection runs require an explicit target. The CLI must not infer
that POST, PUT, PATCH, or DELETE requests are safe.

## 7. Acceptance criteria

1. The VSIX contains `api-j-cli.exe` and contains neither `api-j.exe` nor
   `api-j-bridge.cjs`.
2. `api-j-cli --help` and `--version` run without Node.js.
3. CLI analyze finds six operations in the deterministic Spring fixture.
4. CLI sync previews and then writes the same ten collection/state files as MCP.
5. A second unchanged sync performs zero writes.
6. CLI run executes a real local Spring endpoint and writes a redacted report
   under the project-level `.api-testing/reports` directory.
7. MCP discovers eight tools and completes analyze, plan, apply, draft, approved
   run, status, and cancellation without starting any `api-j.exe` process.
8. VS Code and Kiro register `api-j-cli.exe mcp`; integrated terminals can
   resolve the bundled CLI without a global PATH modification.
9. Existing agent tests, desktop draft tests, offline security checks, and a
   production extension build pass.
10. Package content, hashes, SBOM, and release documentation describe the new
    primary/optional product boundary accurately.

## 8. Non-goals

- Removing the optional desktop repository.
- Adding cloud execution, telemetry, or third-party API upload.
- Storing credentials in the collection or `.api-testing`.
- Automatically approving AI-authored tests.
- Installing a global Windows service, daemon, shell profile, or machine-wide
  PATH entry.
