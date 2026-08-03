const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ApiJMcpService } = require('../out/mcp/ApiJMcpService');
const { JsonRpcServer } = require('../out/mcp/JsonRpcServer');
const { parseYaml, stringifyYaml } = require('../out/sync/OpenCollectionConverter');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-mvc');

test('T01-T03 analyze, preview, and apply an authorized workspace through the MCP service', async () => {
  await withAuthorizedWorkspace(async ({ projectRoot, authorizationFile, dataDirectory }) => {
    const service = new ApiJMcpService({ authorizationFile, dataDirectory });
    const analysis = await service.callTool('analyze_spring_project', { projectPath: projectRoot, locale: 'ja-JP' });
    assert.equal(analysis.locale, 'ja-JP');
    assert.equal(analysis.stats.operationCount, 13);
    assert.equal(analysis.diagnostics.counts.error, 0);
    assert.equal(path.isAbsolute(analysis.openApiResourcePath), true);
    assert.equal((await fs.stat(analysis.openApiResourcePath)).isFile(), true);

    const collectionPath = path.join(projectRoot, 'api-tests');
    const plan = await service.callTool('plan_api_workspace_sync', {
      analysisId: analysis.analysisId,
      collectionPath,
    });
    assert.deepEqual(plan.counts, { created: 13, updated: 0, orphaned: 0, conflicts: 0, unchanged: 0 });
    await assert.rejects(fs.access(path.join(collectionPath, 'opencollection.yml')));

    const applied = await service.callTool('apply_api_workspace_sync', { planId: plan.planId, includeFiles: true });
    assert.equal(applied.writtenFileCount, 17);
    assert.equal(applied.writtenFiles.length, 17);
    assert.deepEqual(applied.remainingConflicts, []);
    assert.equal((await fs.stat(path.join(collectionPath, 'opencollection.yml'))).isFile(), true);

    const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/sync-state.json'), 'utf8'));
    const projectConfig = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/project.json'), 'utf8'));
    assert.equal(projectConfig.locale, 'ja-JP');
    const sourceKey = Object.keys(state.entries).find((key) => key.includes('#list('));
    const requestPath = path.join(collectionPath, state.entries[sourceKey].relativeFile);
    const request = parseYaml(await fs.readFile(requestPath, 'utf8'));
    request.http.headers[0].disabled = false;
    await fs.writeFile(requestPath, stringifyYaml(request), 'utf8');
    const controllerPath = path.join(projectRoot, 'src/main/java/internal/apij/fixture/api/UserController.java');
    const controller = await fs.readFile(controllerPath, 'utf8');
    await fs.writeFile(controllerPath, controller.replace('required = false', 'required = true'), 'utf8');

    const changedAnalysis = await service.callTool('analyze_spring_project', { projectPath: projectRoot });
    const conflictPlan = await service.callTool('plan_api_workspace_sync', {
      analysisId: changedAnalysis.analysisId,
      collectionPath,
    });
    assert.equal(conflictPlan.counts.conflicts, 1);
    const conflictSourceKey = conflictPlan.items.find((item) => item.status === 'conflict').sourceKey;
    const resolved = await service.callTool('apply_api_workspace_sync', {
      planId: conflictPlan.planId,
      conflictDecisions: { [conflictSourceKey]: 'local' },
    });
    assert.deepEqual(resolved.remainingConflicts, []);
  });
});

test('MCP rejects absolute paths outside the IDE-authorized workspace', async () => {
  await withAuthorizedWorkspace(async ({ authorizationFile, dataDirectory }) => {
    const service = new ApiJMcpService({ authorizationFile, dataDirectory });
    const outside = path.resolve(os.tmpdir(), 'not-authorized?token=must-not-appear');
    await assert.rejects(
      service.callTool('analyze_spring_project', { projectPath: outside, password: 'must-not-appear' }),
      /MCP_PATH_NOT_AUTHORIZED/
    );
    const audit = await fs.readFile(path.join(dataDirectory, 'audit', 'rejected-tools.jsonl'), 'utf8');
    const event = JSON.parse(audit.trim());
    assert.equal(event.event, 'mcp_tool_rejected');
    assert.equal(event.tool, 'analyze_spring_project');
    assert.equal(event.code, 'MCP_PATH_NOT_AUTHORIZED');
    assert.deepEqual(event.inputKeys, ['password', 'projectPath']);
    assert.match(event.pathFingerprints.projectPath, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(audit, /must-not-appear|not-authorized/);
  });
});

test('MCP validates, publishes, and returns a runnable API test without a second approval', async () => {
  await withAuthorizedWorkspace(async ({ projectRoot, authorizationFile, dataDirectory }) => {
    const collectionPath = path.join(projectRoot, 'api-tests');
    await fs.mkdir(collectionPath, { recursive: true });
    await fs.writeFile(path.join(collectionPath, 'opencollection.yml'), 'opencollection: 1.0.0\ninfo:\n  name: tests\n');
    const service = new ApiJMcpService({ authorizationFile, dataDirectory });
    const created = await service.callTool('create_api_test', {
      collectionPath,
      test: {
        source: { operationId: 'getUser' },
        request: {
          name: 'Get user contract', method: 'GET', url: '{{baseUrl}}/users/1',
          headers: [{ name: 'Authorization', value: '{{apiToken}}' }],
          assertions: [
            { kind: 'status', status: 200 },
            { kind: 'schema', schema: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } } },
            { kind: 'required', paths: ['id'] },
            { kind: 'boundary', path: 'id', operator: 'gte', value: 1 },
            { kind: 'auth-failure', statuses: [401, 403] },
          ],
        },
      },
    });
    assert.equal(created.status, 'ready');
    assert.equal(created.approvalRequired, false);
    assert.match(created.file, /^requests\/ai\/.+\.yml$/);
    const stored = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing', 'generated-tests', `${created.testId}.json`), 'utf8'));
    assert.equal(stored.source.kind, 'ai');
    assert.equal(stored.locale, 'zh-CN');
    assert.equal('prompt' in stored, false);
    assert.equal(stored.request.headers[0].value, '{{apiToken}}');
    assert.equal(stored.status, 'ready');
    assert.deepEqual(stored.request.assertions.map((item) => item.kind), ['status', 'schema', 'required', 'boundary', 'auth-failure']);
    await fs.access(path.join(collectionPath, ...created.file.split('/')));
    await assert.rejects(service.callTool('create_api_test', {
      collectionPath,
      test: { request: { name: 'bad', method: 'GET', url: '{{baseUrl}}', headers: [{ name: 'Authorization', value: 'Bearer secret' }], assertions: [{ kind: 'status', status: 200 }] } },
    }), /must use a variable reference/);
  });
});

test('MCP generates a runnable contract test locally from analysisId and operationId', async () => {
  await withAuthorizedWorkspace(async ({ projectRoot, authorizationFile, dataDirectory }) => {
    const service = new ApiJMcpService({ authorizationFile, dataDirectory });
    const collectionPath = path.join(projectRoot, 'api-tests');
    const plan = await service.callTool('plan_api_workspace_sync', { projectPath: projectRoot, collectionPath, locale: 'en-US' });
    await service.callTool('apply_api_workspace_sync', { planId: plan.planId });
    const operationId = plan.items.find((item) => item.operationId.includes('_get_')).operationId;
    const created = await service.callTool('create_api_test', {
      collectionPath,
      analysisId: plan.analysisId,
      operationId,
      preset: 'contract',
      parameterValues: { id: '7' },
    });
    const stored = JSON.parse(await fs.readFile(path.join(projectRoot, '.api-testing/generated-tests', `${created.testId}.json`), 'utf8'));
    assert.deepEqual(stored.request.assertions.map((item) => item.kind), ['status', 'schema', 'required', 'boundary']);
    assert.equal(stored.request.url, '{{baseUrl}}/api/users/{id}');
    assert.deepEqual(stored.request.params, [{ name: 'id', value: '7', type: 'path' }]);
    assert.equal(stored.request.assertions.find((item) => item.kind === 'boundary').value, 7);
    assert.equal(stored.status, 'ready');
    assert.equal(stored.publishedFile, created.file);
  });
});

test('JSON-RPC handshake and tool discovery use newline-delimited stdout only', async () => {
  await withAuthorizedWorkspace(async ({ authorizationFile, dataDirectory }) => {
    const stdout = [];
    const stderr = [];
    const server = new JsonRpcServer(
      new ApiJMcpService({ authorizationFile, dataDirectory }),
      (line) => stdout.push(line),
      (line) => stderr.push(line)
    );
    await server.receiveLine(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    }));
    await server.receiveLine(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    await server.receiveLine(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }));

    assert.equal(stderr.length, 0);
    assert.equal(stdout.length, 2);
    const initialize = JSON.parse(stdout[0]);
    const tools = JSON.parse(stdout[1]);
    assert.equal(initialize.result.protocolVersion, '2025-11-25');
    assert.deepEqual(tools.result.tools.map((tool) => tool.name), [
      'analyze_spring_project',
      'plan_api_workspace_sync',
      'apply_api_workspace_sync',
      'create_api_test',
      'run_api_tests',
      'get_test_run',
      'cancel_test_run',
    ]);
    assert.equal(tools.result.tools[0].annotations.readOnlyHint, true);
    assert.equal(tools.result.tools[2].annotations.destructiveHint, true);
  });
});

test('compiled stdio entrypoint exchanges real MCP protocol messages', async () => {
  await withAuthorizedWorkspace(async ({ authorizationFile, dataDirectory }) => {
    const child = spawn(process.execPath, [path.resolve(__dirname, '../out/mcp/main.js')], {
      env: { ...process.env, API_J_AUTHORIZED_ROOTS: authorizationFile, LOCALAPPDATA: path.dirname(dataDirectory) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const output = [];
    let pending = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      output.push(...lines.filter(Boolean).map(JSON.parse));
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    await waitFor(() => output.length === 2);
    child.kill();
    assert.equal(output[0].result.serverInfo.name, 'api-j');
    assert.equal(output[1].result.tools.length, 7);
  });
});

async function withAuthorizedWorkspace(callback) {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-mcp-'));
  const projectRoot = path.join(temporaryRoot, 'project');
  const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
  const dataDirectory = path.join(temporaryRoot, 'data');
  try {
    await fs.cp(fixtureRoot, projectRoot, { recursive: true });
    await fs.writeFile(authorizationFile, `${JSON.stringify({
      schemaVersion: 1,
      roots: [{ path: projectRoot, authorizedAt: '2026-08-01T00:00:00.000Z', source: 'vscode' }],
    }, null, 2)}\n`, 'utf8');
    await callback({ projectRoot, authorizationFile, dataDirectory });
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function waitFor(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for MCP response');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
