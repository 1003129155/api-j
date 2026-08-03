# WP00 Source and Build Baseline

Status: build baseline complete. The upstream installer is retained only as
historical WP00 evidence; the active desktop artifact is now the api-J portable
executable. Interactive request acceptance remains for the first generated API
workspace in WP20.

## Environment

- Windows x64
- Node.js `v24.14.0`
- npm `11.9.0`
- Git `2.53.0.windows.1`
- VS Code `1.123.0`
- Kiro `1.0.138`
- Maven `3.9.11`
- Java `21.0.8`
- Python `3.9.13`/`3.11.9` discoverable by node-gyp
- Visual Studio 2026 Community C++ tooling and Windows SDK `10.0.26100.0`

Node 24 is accepted for the current baseline because both codebases compile.
The desktop repository's `.nvmrc` remains useful as its upstream reference, not
as a forced local downgrade.

## Source stabilization

| Repository | Imported archive | Upstream commit | Internal snapshot |
| --- | --- | --- | --- |
| `api-j-agent` | `vs-apifox-main` | unavailable; archive stripped `.git` | `a9dde6fcf132c3bb4be93be73f3836f52eef55c0` |
| `api-j-desktop` | `bruno-main` | unavailable; archive stripped `.git` | `6cdac2da4f39c0cee6900354378f71903ad651ad` |

No internal remote URL was provided, so local Git repositories were initialized
without inventing a remote. A company remote must be assigned before team
distribution.

## Build results

| Component | Result | Baseline artifact | SHA-256 |
| --- | --- | --- | --- |
| IDE extension | pass | `api-j-agent/vs-apifox-helper-3.0.2.vsix` | `637A417C15BEE084A5655A723BFB87A3FC3EAC1E9A1F10913BB1DEBBEA9E5110` |
| Desktop x64 | pass | `api-j-desktop/packages/bruno-electron/out/bruno_2.0.0_x64_win.exe` | `B3A945E44FC7F1C9133B7C726CFFCCD6E0868C3E578F83DB1833631EB16ACD29` |

These are upstream-branded diagnostic artifacts, not releasable api-J files.
WP30 and WP40 replace the identity and packaging.

The active WP40 desktop artifact supersedes that diagnostic package:

| Component | Result | Artifact | SHA-256 |
| --- | --- | --- | --- |
| api-J portable desktop | pass | `api-j-desktop/packages/bruno-electron/out/api-j.exe` | `16FD35F21C3BFE593E66A99B1EE7864A2980EDEB5D4E47E2F08E84EBA36ED036` |

It is a single-file Electron portable target, not an installer. Its Windows
product metadata, window title, About window, protocol and application icon use
the api-J identity.

## Compatibility and findings

- VS Code and Kiro expose compatible VSIX install switches, isolated extension
  directories, isolated user-data directories, and `--add-mcp`.
- Both IDE CLIs installed and listed the isolated baseline VSIX as
  `wangrc.vs-apifox-helper@3.0.2`; this upstream identifier is test evidence
  only and will be replaced by api-J in WP30.
- The extension engine requirement (`^1.100.0`) is satisfied by both installed
  hosts.
- The original extension lock file had one dead private Nexus URL; it was
  replaced with the same package/version on the npm registry.
- The desktop Web build reads remote changelog resources. Offline production
  builds need local assets.
- Electron packaging originally hard-coded x64 and ARM64 together. api-J targets
  Windows x64, so WP00 restricted the Windows target to x64.
- The upstream Electron wrapper swallowed packager errors. It now propagates a
  failing exit code.
- Rollup reports existing type-resolution and old TypeScript syntax warnings in
  converter/sandbox packages, but the upstream build exits successfully.
- npm 11 warns that the repository's `min-release-age` setting will change in a
  future npm major release.

## Dependency and license baseline

- Exact JavaScript dependency graphs are locked by each repository's committed
  `package-lock.json`.
- The agent source license is MIT (`api-j-agent/LICENSE`).
- The desktop source license is MIT (`api-j-desktop/license.md`).
- npm restored 179 agent packages and 2,661 desktop packages.
- Full transitive SBOM and consolidated third-party notices are release gates in
  WP80; adding new runtime dependencies before that requires license review.

## Network accesses observed

- npm registry dependency archives during `npm ci`.
- A remote resource referenced while compiling the upstream changelog Markdown.
- Electron `37.6.1` headers for native module rebuilds.
- Electron Builder NSIS and signing-tool caches from its release artifact host.

Internal/offline reproduction therefore requires an approved npm mirror plus a
pre-populated Electron/Electron Builder artifact mirror or cache.

## Remaining WP00 acceptance boundary

The Spring MVC fixture builds successfully with
`mvn.cmd -q -DskipTests package`. Its six expected operations are checked into
`expected-endpoints.json`, including PATCH so WP10 can prove the missing mapping
support was added.

The baseline proves both source trees can build and that the VSIX can be
installed by both IDE CLIs. Opening a generated collection and sending a sample
request depends on the OpenCollection writer introduced by WP20; until then the
desktop executable is only a build/runtime baseline.
