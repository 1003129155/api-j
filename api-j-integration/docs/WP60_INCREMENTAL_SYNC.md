# WP60 Incremental Sync and Conflict Protection Evidence

Status: complete.

## Delivered behavior

- deterministic three-way merge based on the last generated snapshot;
- stable keys for headers, parameters, assertions, and variables;
- stale `planId`, workspace hash, state hash, and per-file hash validation;
- atomic writes, backups, and rollback;
- removed source operations retained as `orphaned` requests;
- explicit per-operation conflict decisions: `local` or `generated`;
- advancing the generated baseline after a local decision, so the same conflict
  is not reported again on the next unchanged analysis;
- an IDE command that renders a Markdown SyncPlan preview, collects each
  conflict decision, and displays a modal confirmation before any write.

Conflict candidate models remain internal. MCP and IDE previews expose only the
operation identity, relative file, summary, changed field paths, and counts.

## Verification

```powershell
cd api-j-agent
npm.cmd test
npm.cmd run build:mcp
npm.cmd run verify:mcp
```

The suite now contains 25 passing tests, including:

- preserving a manual assertion while updating a generated field;
- rejecting unresolved conflicts;
- resolving a conflict by preserving the local request;
- resolving a conflict by applying the generated request;
- updating the generated baseline and producing zero changes on the next sync;
- refusing a stale plan after a target file changes;
- keeping removed requests as orphaned files;
- ensuring the preview does not expose internal source keys;
- exercising conflict decisions through MCP T03.

The standalone `api-j-mcp.exe` verification also performs T01 -> T02 -> T03,
then creates a real local/generated header conflict and resolves it through T03.

Final packaged artifact after WP60:

- file: `api-j-agent/api-j-win32-x64.vsix`;
- size: `134242334` bytes;
- SHA-256: `804E941C9DD7F078065314589752E8280C77B0F990A43E0EFC576BFEECAD0A41`;
- package contents: 11 required files.
