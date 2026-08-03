# WP50 Runner and Desktop Bridge Evidence

Status: complete.

## Delivered

- Shared `RunEvent`, `RunReport`, status, target, and statistics contracts.
- A local OpenCollection HTTP runner with environment interpolation, assertions,
  request/directory/collection targets, timeout, cancellation, and atomic reports.
- Monotonic event sequences and incremental polling with `afterSequence`.
- Recursive redaction for authorization, cookies, tokens, secrets, passwords,
  API keys, Basic/Bearer values, and sensitive URL query values.
- Four-byte big-endian length-prefixed JSON frames with a 1 MiB input limit.
- Per-installation 256-bit credential and HMAC challenge-response authentication.
- A per-user SID pipe name and authorization checks at both MCP and Bridge
  boundaries, including canonical-path/junction checks.
- Lazy hidden desktop Bridge startup without a renderer window, onboarding, or
  shell command construction.
- MCP tools T04 `run_api_tests`, T05 `get_test_run`, and T06
  `cancel_test_run`. T04 is non-blocking and returns a `runId`.
- Stable runtime release of `api-j-bridge.cjs`, `api-j-mcp.exe`, and `api-j.exe`.
- A human-run adapter around the mature desktop execution engine. It preserves
  scripts, OAuth2, cookies, request jumps, assertions, and existing Redux events
  while emitting the same `runId`, `RunEvent`, and atomic redacted `RunReport`
  contract used by AI-triggered runs.
- The desktop Runner stores and displays the shared `runId` for every run.

Human runs intentionally retain the full desktop execution engine rather than
being downgraded to the smaller file-based HTTP engine. Both engines now feed one
run lifecycle, event schema, report layout, redaction policy, and visible run ID.

## Verification

`npm.cmd test` passes 29/29 tests. The new tests exercise:

- split and coalesced length-prefixed frames and oversized-frame rejection;
- a real local HTTP server, request execution, assertions, exact event order,
  report persistence, and secret/cookie redaction;
- cancellation while a real request is in flight;
- authenticated and rejected Bridge clients;
- T04 -> T05 incremental polling and T04 -> T06 cancellation through the same
  Bridge and runner instance;
- the cancellation race between reading a request file and attaching the fetch
  abort listener;
- terminal status becoming visible only after its report path is durable.

Desktop regression evidence additionally includes:

- human recorder tests: 2/2 passing, including ordered events, cancellation,
  atomic report creation, and secret/cookie redaction;
- existing network Runner tests: 10/10 passing;
- existing Redux runner/timeline tests: 12/12 passing, including shared `runId`;
- a successful production web build containing the Runner ID display.

The final packaged desktop Bridge was also exercised against a real local HTTP
server. Both unpacked and portable `api-j.exe` runs used Electron's bundled Node
runtime without initializing Chromium/GPU. Each completed successfully with six
ordered events, exited automatically, and left no `api-j` process behind.

Final artifact for this increment:

- file: `api-j-agent/api-j-win32-x64.vsix`;
- size: `134294289` bytes;
- SHA-256: `25F8DA6A90D45CCB7AD76A8B738EF4F39DA40BEA31A474EA528DCCB4BE972D6C`;
- package contents: 12 required files;
- isolated installation: VS Code and Kiro both succeeded.
