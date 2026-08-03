# WP10 Spring Analyzer Evidence

Status: complete.

The analyzer is a pure Node module behind an injectable filesystem interface.
The VS Code parser is now a thin workspace adapter; analysis, normalized models,
diagnostics, stable source identities, and OpenAPI generation do not import the
VS Code API.

## Implemented

- deterministic `ApiProjectModel`, `Diagnostic[]`, and scan statistics;
- stable `sourceKey` and hashed `operationId` values;
- `@PatchMapping`, `@RequestHeader`, path, query, and request-body handling;
- class and Java Record schemas, including nested objects, collections, maps,
  and required validation annotations;
- per-file syntax diagnostics with code, severity, file, line, and character;
- deterministic OpenAPI 3.0.1 generation with `x-source-key` and
  `x-source-location`;
- continued analysis when one Java source file is invalid.

## Verification

```powershell
cd api-j-agent
npm.cmd test

cd ..\api-j-integration\fixtures\spring-mvc
mvn.cmd -q -DskipTests package
```

The Node suite contains seven passing tests covering `AT-AN-001`, `AT-AN-002`,
and `AT-AN-003`. The Spring MVC fixture also compiles successfully with Maven.

The packaged extension was installed and listed successfully with isolated
VS Code and Kiro extension/user-data directories:

- artifact: `api-j-agent/api-j-win32-x64.vsix`;
- current size after WP20: `538735` bytes;
- current SHA-256 after WP20: `1B87DA18ABD88859EA78DD4DFA35B8FC386C1D13ABD1C5DDFF15F4C28008F038`;
- extension identity: `api-j-internal.api-j-agent@0.1.0`.

The VSIX contains the compiled analyzer and excludes test fixtures, TypeScript
sources, source maps, and the removed legacy OpenAPI generator.
