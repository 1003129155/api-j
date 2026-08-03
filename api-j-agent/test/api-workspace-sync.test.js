const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument } = require('../out/analyzer/OpenApiDocumentGenerator');
const { applyApiWorkspaceSync, planApiWorkspaceSync, resolveApiWorkspaceSyncPlan } = require('../out/sync/ApiWorkspaceSync');
const { parseYaml, stringifyYaml } = require('../out/sync/OpenCollectionConverter');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-mvc');

test('plans without writing, then creates a loadable OpenCollection workspace', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi });

    assert.equal(plan.created.length, 13);
    assert.equal(plan.conflicts.length, 0);
    await assert.rejects(fs.access(path.join(collectionPath, 'opencollection.yml')));

    const result = await applyApiWorkspaceSync(plan);
    assert.equal(result.writtenFiles.length, 17);
    const root = parseYaml(await fs.readFile(path.join(collectionPath, 'opencollection.yml'), 'utf8'));
    const projectConfig = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/project.json'), 'utf8'));
    const environment = parseYaml(await fs.readFile(path.join(collectionPath, 'environments/local.yml'), 'utf8'));
    assert.equal(root.opencollection, '1.0.0');
    assert.equal(projectConfig.locale, 'zh-CN');
    assert.equal(environment.variables[0].name, 'baseUrl');

    const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
    assert.equal(Object.keys(state.entries).length, 13);
    for (const entry of Object.values(state.entries)) {
      const request = parseYaml(await fs.readFile(path.join(collectionPath, entry.relativeFile), 'utf8'));
      assert.equal(request.info.type, 'http');
      assert.match(request.http.url, /^\{\{baseUrl\}\}\//);
      assert.equal(request.extensions['api-j'].sourceKey.length > 0, true);
    }
  });
});

test('repeating the same sync produces zero text changes', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const before = await snapshotDirectory(projectRoot);
    const second = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi });

    assert.equal(second.unchanged.length, 13);
    assert.equal(second.writes.length, 0);
    assert.deepEqual(await snapshotDirectory(projectRoot), before);
  });
});

test('preserves a manual assertion while applying a generated summary change', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
    const sourceKey = Object.keys(state.entries).find((key) => key.includes('#get('));
    const requestPath = path.join(collectionPath, state.entries[sourceKey].relativeFile);
    const local = parseYaml(await fs.readFile(requestPath, 'utf8'));
    local.runtime = { assertions: [{ expression: 'res.status', operator: 'eq', value: '200' }] };
    await fs.writeFile(requestPath, stringifyYaml(local), 'utf8');

    const changed = structuredClone(openApi);
    changed.paths['/api/users/{id}'].get.summary = 'Get one user';
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });
    assert.equal(plan.conflicts.length, 0);
    assert.equal(plan.updated.length, 1);
    await applyApiWorkspaceSync(plan);

    const merged = parseYaml(await fs.readFile(requestPath, 'utf8'));
    assert.equal(merged.info.name, 'Get one user');
    assert.equal(merged.runtime.assertions[0].expression, 'res.status');
  });
});

test('reports a field conflict and refuses to apply it', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
    const sourceKey = Object.keys(state.entries).find((key) => key.includes('#list('));
    const requestPath = path.join(collectionPath, state.entries[sourceKey].relativeFile);
    const local = parseYaml(await fs.readFile(requestPath, 'utf8'));
    local.http.headers[0].disabled = false;
    await fs.writeFile(requestPath, stringifyYaml(local), 'utf8');

    const changed = structuredClone(openApi);
    const header = changed.paths['/api/users'].get.parameters.find((parameter) => parameter.in === 'header');
    header.required = true;
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });

    assert.equal(plan.conflicts.length, 1);
    assert.ok(plan.conflicts[0].fields.some((field) => field.includes('headers')));
    await assert.rejects(applyApiWorkspaceSync(plan), /SYNC_CONFLICTS_UNRESOLVED/);
  });
});

test('resolves a conflict by preserving the local value and advancing the generated baseline', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    const conflict = await createHeaderConflict(projectRoot, collectionPath, openApi);
    const resolved = await resolveApiWorkspaceSyncPlan(conflict.plan, { [conflict.sourceKey]: 'local' });
    assert.equal(resolved.conflicts.length, 0);
    await applyApiWorkspaceSync(resolved);

    assert.equal(await fs.readFile(conflict.requestPath, 'utf8'), conflict.localContent);
    const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
    assert.deepEqual(
      state.entries[conflict.sourceKey].generatedSnapshot,
      conflict.plan.conflictCandidates[conflict.sourceKey].generatedModel
    );

    const repeated = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: conflict.changedOpenApi });
    assert.equal(repeated.conflicts.length, 0);
    assert.equal(repeated.writes.length, 0);
  });
});

test('resolves a conflict by applying the generated value', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    const conflict = await createHeaderConflict(projectRoot, collectionPath, openApi);
    const resolved = await resolveApiWorkspaceSyncPlan(conflict.plan, { [conflict.sourceKey]: 'generated' });
    assert.equal(resolved.conflicts.length, 0);
    await applyApiWorkspaceSync(resolved);

    assert.equal(await fs.readFile(conflict.requestPath, 'utf8'), conflict.generatedContent);
  });
});

test('marks a removed source operation orphaned without deleting its request', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const changed = structuredClone(openApi);
    delete changed.paths['/api/users/{id}/display-name'].patch;
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });
    assert.equal(plan.orphaned.length, 1);
    const requestPath = path.join(collectionPath, plan.orphaned[0].relativeFile);
    await applyApiWorkspaceSync(plan);

    const request = parseYaml(await fs.readFile(requestPath, 'utf8'));
    assert.equal(request.extensions['api-j'].status, 'orphaned');
    assert.equal((await fs.stat(requestPath)).isFile(), true);
  });
});

test('rejects a stale plan after a request file changes', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const changed = structuredClone(openApi);
    changed.paths['/api/users'].get.summary = 'Changed remotely';
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });
    const requestFile = plan.writes.find((write) => write.relativePath.endsWith('.yml')).absolutePath;
    await fs.appendFile(requestFile, '\n# changed after planning\n', 'utf8');
    await assert.rejects(applyApiWorkspaceSync(plan), /SYNC_PLAN_STALE/);
  });
});

test('adding a route does not renumber or rewrite existing requests', async () => {
  await withWorkspace(async ({ projectRoot, collectionPath, openApi }) => {
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
    const changed = structuredClone(openApi);
    changed.paths['/api/users/{id}/snapshot'] = {
      get: {
        operationId: 'user_snapshot_stable',
        summary: 'User snapshot',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'OK' } },
        'x-source-key': 'fixture.UserController#snapshot(long)',
        'x-source-location': { file: 'UserController.java', line: 100, character: 0 },
      },
    };
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });
    assert.equal(plan.created.length, 1);
    assert.equal(plan.updated.length, 0);
    assert.equal(plan.unchanged.length, 13);
  });
});

async function withWorkspace(callback) {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-sync-'));
  const collectionPath = path.join(projectRoot, 'api-tests');
  try {
    const analysis = await new SpringAnalyzer().analyze(fixtureRoot);
    const openApi = generateOpenApiDocument(analysis.project);
    await callback({ projectRoot, collectionPath, openApi });
  } finally {
    await fs.rm(projectRoot, { recursive: true, force: true });
  }
}

async function createHeaderConflict(projectRoot, collectionPath, openApi) {
  await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));
  const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
  const sourceKey = Object.keys(state.entries).find((key) => key.includes('#list('));
  const requestPath = path.join(collectionPath, state.entries[sourceKey].relativeFile);
  const local = parseYaml(await fs.readFile(requestPath, 'utf8'));
  local.http.headers[0].disabled = false;
  const localContent = stringifyYaml(local);
  await fs.writeFile(requestPath, localContent, 'utf8');
  const changedOpenApi = structuredClone(openApi);
  const header = changedOpenApi.paths['/api/users'].get.parameters.find((parameter) => parameter.in === 'header');
  header.required = true;
  const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changedOpenApi });
  assert.equal(plan.conflicts.length, 1);
  const generatedContent = stringifyYaml(plan.conflictCandidates[sourceKey].generatedModel);
  return { plan, sourceKey, requestPath, changedOpenApi, localContent, generatedContent };
}

async function snapshotDirectory(root) {
  const entries = {};
  async function visit(directory) {
    let children;
    try {
      children = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const child of children.sort((left, right) => left.name.localeCompare(right.name))) {
      const childPath = path.join(directory, child.name);
      if (child.isDirectory()) await visit(childPath);
      else entries[path.relative(root, childPath).replace(/\\/g, '/')] = await fs.readFile(childPath, 'utf8');
    }
  }
  await visit(root);
  return entries;
}
