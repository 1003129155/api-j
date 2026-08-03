# WP80 — Release hardening and internal delivery

> Superseded packaging note (2026-08-02): the approved
> [CLI-first refactor](CLI_FIRST_REFACTOR_SPEC.md) removes the desktop Bridge and
> embedded desktop executable from the VSIX. The primary artifact now contains
> `api-j-cli.exe`; MCP runs its `mcp` subcommand and uses an in-process local
> Runner. The desktop remains an optional separately delivered GUI. Corporate
> signing is not required by the current internal release policy.

## Result

WP80 implementation and local acceptance are complete. The 0.1.1 release is
deliberately **not publishable** on this workstation because no corporate
code-signing certificate, internal registry URL, or software-center drop is
configured. The gates fail closed and record both external prerequisites in
`packaging/release-manifest.json`.

## Security acceptance

- `e2e/verify-wp80-offline-security.js` blocks every non-loopback socket in the
  test process and completes analyze → sync → human run → AI draft → desktop
  immediate test publication → AI run. Observed egress is loopback only.
- Traversal, junction escape, and command-shaped path values are rejected before
  process invocation. `DesktopBridgeClient` uses argument arrays and
  `shell: false`.
- Named Pipe authentication uses a per-user 256-bit credential, nonce challenge,
  HMAC-SHA256 proof, constant-time comparison, frame limits, and the user SID.
- Rejected MCP calls append a redacted JSONL audit record containing only tool,
  error code, input key names, and SHA-256 path fingerprints.
- Reports, events, errors, generated-test provenance, and audit records are checked for
  credential leakage.
- The unused Golden Edition/PostHog component, production dependency, and public
  promotion links were removed. External URL opening rejects non-HTTP(S).

## Supply chain

`node security/generate-supply-chain.js` refreshes the CycloneDX SBOM, license
inventory, third-party notices, and npm advisory report in `security/`.

The source audit is retained without hiding findings. The packaged Electron
ASAR is checked separately by `security/verify-artifact-vulnerabilities.js`;
its gate reports zero reachable high/critical findings. Browser build tools
such as JSHint, Canvas/node-pre-gyp, and tar remain in the monorepo lock but are
not present in `app.asar`.

## Installation lifecycle

`e2e/verify-wp80-install-lifecycle.js` performed a real isolated lifecycle in
both VS Code and Kiro: install 0.1.0, upgrade to 0.1.1, uninstall, and verify
that project collection, configuration, and report hashes never change.
Evidence is in `packaging/install-lifecycle-report.json`. Normal IDE profiles
are not modified.

## Real Spring pilot

The Maven Spring Boot 3.3.5 pilot under `fixtures/spring-mvc` builds as an
executable JAR. `e2e/verify-wp80-real-spring.js` starts Tomcat on loopback,
analyzes and syncs six controller operations, runs a generated request as a
human, approves an AI draft, and passes four assertions against live Java.

## Signing and publishing

`packaging/sign-release.ps1` signs and verifies both EXEs with Authenticode and
creates a detached CMS signature for the VSIX. It requires an installed
corporate certificate with a private key and never creates a self-signed
production certificate.

`packaging/publish-internal.ps1` supports an OpenVSX-compatible internal
registry or a filesystem software-center drop. It refuses unsigned artifacts.
No public marketplace target is configured.

After company credentials are provisioned:

```powershell
powershell -ExecutionPolicy Bypass -File packaging/sign-release.ps1 -CertificateThumbprint <thumbprint> -TimestampUrl <corporate timestamp URL>
powershell -ExecutionPolicy Bypass -File packaging/publish-internal.ps1 -Target openvsx -Repository <internal URL> -Token <token>
```

## Verified results

- Agent: 32/32 tests.
- Desktop focused tests: 4/4.
- Web production build: passed.
- Standalone packaged MCP T01 → T02 → T03: passed.
- Portable desktop Bridge: passed, 6 ordered events.
- Offline/security chain: passed, zero public egress.
- VS Code and Kiro lifecycle: passed.
- Packaged ASAR gate: zero reachable high/critical findings.
- Real Spring Boot chain: passed.
