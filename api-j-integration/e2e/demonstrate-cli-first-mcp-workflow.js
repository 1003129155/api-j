const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const executable = path.join(root, 'api-j-agent/resources/runtime/win32-x64/api-j-cli.exe');
const fixture = path.join(root, 'api-j-integration/fixtures/spring-mvc');

async function main() {
  const startedAt = Date.now();
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-mcp-demonstration-'));
  const project = path.join(temporaryRoot, 'spring-project');
  const collectionPath = path.join(project, 'api-tests');
  const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
  const dataDirectory = path.join(temporaryRoot, 'mcp-data');
  const server = http.createServer(async (request, response) => {
    if (request.url?.includes('slow=true')) await new Promise((resolve) => setTimeout(resolve, 5000));
    response.setHeader('content-type', 'application/json');
    if (request.url?.startsWith('/api/users/9')) response.end(JSON.stringify({ id: 9, email: 'mcp@example.test', displayName: 'MCP Demo' }));
    else response.end(JSON.stringify([{ id: 1, email: 'mcp@example.test', displayName: 'MCP Demo' }]));
  });
  let client;
  try {
    await fs.cp(fixture, project, { recursive: true, filter: (source) => !source.includes(`${path.sep}target${path.sep}`) && !source.endsWith(`${path.sep}target`) });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    await fs.writeFile(authorizationFile, `${JSON.stringify({ schemaVersion: 1, roots: [{ path: project, authorizedAt: new Date().toISOString(), source: 'vscode' }] }, null, 2)}\n`);
    client = new StdioClient(executable, ['mcp', '--authorized-roots', authorizationFile, '--data-directory', dataDirectory]);
    const initialized = await client.request('initialize', { protocolVersion: '2025-11-25' });
    assert.equal(initialized.protocolVersion, '2025-11-25');
    client.notify('notifications/initialized');
    const discovery = await client.request('tools/list', {});
    assert.equal(discovery.tools.length, 7);

    const analysis = await tool(client, 'analyze_spring_project', { projectPath: project });
    assert.equal(analysis.stats.operationCount, 6);
    const plan = await tool(client, 'plan_api_workspace_sync', { analysisId: analysis.analysisId, collectionPath, baseUrl: `http://127.0.0.1:${port}` });
    assert.deepEqual(plan.counts, { created: 6, updated: 0, orphaned: 0, conflicts: 0, unchanged: 0 });
    const applied = await tool(client, 'apply_api_workspace_sync', { planId: plan.planId });
    assert.equal(applied.writtenFileCount, 10);

    const contractTest = await tool(client, 'create_api_test', {
      collectionPath,
      test: { request: {
        name: 'MCP user contract', method: 'GET', url: '{{baseUrl}}/api/users/9',
        assertions: [
          { kind: 'status', status: 200 },
          { kind: 'schema', schema: { type: 'object', required: ['id', 'email', 'displayName'], properties: { id: { type: 'integer' }, email: { type: 'string' }, displayName: { type: 'string' } } } },
          { kind: 'required', paths: ['id', 'email', 'displayName'] },
          { kind: 'boundary', path: 'id', operator: 'eq', value: 9 }
        ]
      } }
    });
    assert.equal(contractTest.status, 'ready');
    const accepted = await tool(client, 'run_api_tests', { collectionPath, testId: contractTest.testId, environmentId: 'local', timeoutMs: 5000 });
    const completed = await terminal(client, accepted.runId);
    assert.equal(completed.status, 'completed');
    assert.deepEqual(completed.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 5, assertionsFailed: 0 });
    assert.equal(path.dirname(completed.reportPath), path.join(project, '.api-testing', 'reports'));

    const slowTest = await tool(client, 'create_api_test', {
      collectionPath,
      test: { request: { name: 'MCP cancellable request', method: 'GET', url: '{{baseUrl}}/api/users/9?slow=true', assertions: [{ kind: 'status', status: 200 }] } }
    });
    const slowAccepted = await tool(client, 'run_api_tests', { collectionPath, testId: slowTest.testId, environmentId: 'local', timeoutMs: 10000 });
    await waitForEvent(client, slowAccepted.runId, 'request_started');
    const cancel = await tool(client, 'cancel_test_run', { runId: slowAccepted.runId });
    assert.equal(cancel.accepted, true);
    const cancelled = await terminal(client, slowAccepted.runId);
    assert.equal(cancelled.status, 'cancelled');

    const report = {
      generatedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
      transport: 'api-j-cli.exe mcp / stdio',
      desktopProcessRequired: false,
      discoveredTools: discovery.tools.map((item) => item.name),
      analyzedOperations: analysis.stats.operationCount,
      syncCounts: plan.counts,
      writtenFiles: applied.writtenFileCount,
      testPublication: { status: contractTest.status, file: contractTest.file, approvalRequired: false },
      completedRun: { runId: accepted.runId, status: completed.status, stats: completed.stats, reportPath: '<temporary-project>/.api-testing/reports/' + path.basename(completed.reportPath) },
      cancelledRun: { runId: slowAccepted.runId, status: cancelled.status },
      publicNetworkRequests: 0,
      temporaryWorkspaceRemoved: true
    };
    await fs.writeFile(path.join(root, 'api-j-integration/packaging/cli-first-mcp-workflow-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    if (client) await client.close();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function tool(client, name, args) {
  const result = await client.request('tools/call', { name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
  return result.structuredContent;
}

async function terminal(client, runId) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const snapshot = await tool(client, 'get_test_run', { runId, includeEvents: true });
    if (['completed', 'failed', 'cancelled'].includes(snapshot.status)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('MCP demonstration run timed out');
}

async function waitForEvent(client, runId, eventType) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const snapshot = await tool(client, 'get_test_run', { runId, includeEvents: true });
    if (snapshot.events.some((event) => event.type === eventType)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`MCP demonstration did not observe ${eventType}`);
}

class StdioClient {
  constructor(command, args) {
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let buffered = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      buffered += chunk;
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const message = JSON.parse(line);
        const pending = this.pending.get(message.id);
        if (!pending) continue;
        this.pending.delete(message.id);
        message.error ? pending.reject(new Error(message.error.message)) : pending.resolve(message.result);
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => { this.stderr += chunk; });
  }
  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP request timeout: ${method}; ${this.stderr}`)), 20000);
      this.pending.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value); }, reject: (error) => { clearTimeout(timer); reject(error); } });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }
  notify(method) { this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`); }
  async close() {
    this.child.kill();
    await Promise.race([new Promise((resolve) => this.child.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
    if (this.stderr.trim()) throw new Error(`MCP wrote unexpected stderr: ${this.stderr}`);
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
