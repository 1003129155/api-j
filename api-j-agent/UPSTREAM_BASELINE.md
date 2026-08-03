# api-J Agent Upstream Baseline

This repository is the internal working copy of the Spring analysis extension
used as the starting point for api-J.

## Provenance

- Upstream repository: `https://github.com/wangruchao-github/vs-apifox.git`
- Imported archive: `vs-apifox-main`
- Upstream commit: unknown; the supplied archive did not contain `.git`
- Upstream package version: `3.0.2`
- License: MIT (`LICENSE`)
- Imported snapshot: 38 files, 1,182,620 bytes
- Internal snapshot commit: `a9dde6fcf132c3bb4be93be73f3836f52eef55c0`

The internal snapshot commit preserves the supplied archive before api-J
changes. It is the comparison point when an exact upstream commit cannot be
recovered.

## WP00 build

- OS: Windows x64
- Node.js: `v24.14.0`
- npm: `11.9.0`
- VS Code: `1.123.0`
- Commands: `npm.cmd ci`, `npm.cmd run compile`, `npm.cmd run package`
- Artifact: `vs-apifox-helper-3.0.2.vsix`
- SHA-256: `637A417C15BEE084A5655A723BFB87A3FC3EAC1E9A1F10913BB1DEBBEA9E5110`

The imported lock file contained one stale private-registry URL for
`@types/vscode`. WP00 changed only that resolved URL to the official npm
registry so the archived dependency set could be restored. Production builds
must later use the approved internal mirror.

The artifact above is an upstream-branded build used only for baseline
verification. It is not an api-J release artifact.
