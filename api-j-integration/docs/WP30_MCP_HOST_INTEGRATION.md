# WP30 MCP and Dual-Host Integration Evidence

Status: implementation complete; interactive MCP-panel inspection remains a
release smoke-test item.

## Delivered behavior

- A newline-delimited stdio MCP server implementing protocol version
  `2025-11-25`, with negotiation for supported earlier protocol versions.
- T01 `analyze_spring_project`, T02 `plan_api_workspace_sync`, and T03
  `apply_api_workspace_sync` with MCP tool annotations distinguishing read and
  write operations.
- An IDE-managed `authorized-roots.json` shared by VS Code and Kiro. Canonical
  path validation rejects absolute outside paths and junction escapes.
- A VS Code `McpServerDefinitionProvider` contribution and runtime provider
  registration under the stable ID `api-j`.
- A Kiro user-config adapter that requires one approval, parses and backs up the
  existing file, replaces only the owned `mcpServers.api-j` fields, preserves
  other servers/custom settings/`disabledTools`, and writes atomically. Only
  T01 and T02 are auto-approved.
- Versioned resource release to `%LOCALAPPDATA%\api-J\current\`, while the Kiro
  configuration continues to reference the stable current path.
- A Windows x64 Node SEA executable named `api-j-mcp.exe`; it does not require
  a globally installed Node.js. The existing portable `api-j.exe` is packaged
  beside it.
- Status bar, output-channel logging, MCP reconfiguration, and explicit
  workspace-authorization commands.

The MCP transport follows the official newline-delimited stdio requirement and
keeps protocol output on stdout while diagnostics use stderr:
<https://modelcontextprotocol.io/specification/2025-11-25/basic/transports>.
The VS Code registration follows the official MCP extension API:
<https://code.visualstudio.com/api/extension-guides/ai/mcp>. The Kiro merge
shape follows its documented `mcpServers` configuration:
<https://kiro.dev/docs/mcp/configuration/>.

## Automated verification

```powershell
cd api-j-agent
npm.cmd test
npm.cmd run verify:mcp
npm.cmd audit --omit=dev
npm.cmd run package:vsix
```

The Node suite has 25 passing tests after WP60. In addition to the analyzer and sync tests,
it verifies:

- MCP initialize/initialized handshake and three-tool discovery;
- actual newline-delimited protocol exchange with a spawned server process;
- the T01 -> T02 -> T03 positive path, including six analyzed APIs and ten
  atomically written workspace files;
- outside-root and junction-escape rejection;
- Kiro merge preservation, backup behavior, invalid-JSON refusal, and safe
  auto-approval;
- stable resource release without deletion of existing user data.

`verify:mcp` launches the standalone `api-j-mcp.exe`, not the TypeScript test
entrypoint, and repeats the full T01 -> T02 -> T03 flow. Production dependency
audit reports zero vulnerabilities. The complete build dependency audit also
reported zero vulnerabilities after upgrading the VSIX builder and applying
compatible transitive fixes.

## Host packaging verification

The final VSIX was installed with isolated extension and user-data directories
using both the installed VS Code 1.123.0 CLI and Kiro 1.0.138 CLI. Both listed
`api-j-internal.api-j-agent@0.1.0`; both installed manifests contain the
`api-j` MCP provider contribution and both resource executables.

The package contains 11 files only: manifest metadata, the single bundled
extension runtime, the icon, and the two required executables. Source files,
tests, build scripts, dependency trees, source maps, and generated debug logs
are excluded.

## Final artifacts

- VSIX: `api-j-agent/api-j-win32-x64.vsix`
- VSIX size after WP60: `134242334` bytes
- VSIX SHA-256 after WP60: `804E941C9DD7F078065314589752E8280C77B0F990A43E0EFC576BFEECAD0A41`
- MCP EXE size after WP60: `92310016` bytes
- MCP EXE SHA-256 after WP60: `DEF46DAB49B6138680411F0987AA3FD29A3AA56ADEC5A15682CA2F4C3380A270`

The executables and VSIX are unsigned development artifacts. Organization
allow-listing, code signing, and a human visual check of both MCP panels belong
to the WP80 release gate.
