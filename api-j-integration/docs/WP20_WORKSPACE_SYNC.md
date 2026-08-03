# WP20 API Workspace Sync Evidence

Status: complete.

The api-J sync core converts the deterministic OpenAPI 3.0.1 model into a local
OpenCollection YAML workspace. Planning is read-only. Applying a plan validates
the current workspace and state hashes, writes through temporary files, creates
backups for overwritten files, and rolls back changes after a write failure.

## Generated workspace

- `opencollection.yml` collection root;
- one stable request filename per `operationId`;
- `environments/local.yml` containing only a local `baseUrl` template;
- `.api-testing/project.json` project metadata;
- `.api-testing/sync-state.json` generated baselines keyed by `sourceKey`.

Source locations stored in YAML are project-relative, so generated assets do
not expose developer-machine paths and are stable across machines.

## Automated verification

```powershell
cd api-j-agent
npm.cmd test

cd ..\api-j-integration
node scripts\generate-wp20-fixture.js
node scripts\validate-wp20-fixture.js
node scripts\validate-wp20-watcher.js
```

The combined Node suite has 13 passing tests. The workspace synchronization
tests verify:

- planning performs no writes;
- an empty directory produces six request files plus collection, environment,
  project, and state files;
- identical input produces six unchanged operations and zero writes;
- a manually added assertion survives a generated field update;
- concurrent edits to the same Header field produce a conflict and block apply;
- removed source operations become orphaned without deleting request files;
- plans are rejected after any target file changes.

The generated fixture is loaded successfully by the desktop filestore parser
and the CLI collection loader used by the runner. It reports OpenCollection YAML
format, six HTTP requests, and the Local environment. A watcher acceptance run
observed the atomic request update as a `change` event.

## Packaged artifact

- file: `api-j-agent/api-j-win32-x64.vsix`;
- size: `538735` bytes;
- SHA-256: `1B87DA18ABD88859EA78DD4DFA35B8FC386C1D13ABD1C5DDFF15F4C28008F038`.

The VSIX contains the compiled sync core and the Node runtime portion of the
YAML parser. Browser-only YAML files and test sources are excluded.
