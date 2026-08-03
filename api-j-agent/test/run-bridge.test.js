const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { LocalApiRunner } = require('../out/run/LocalApiRunner');
const { ApiJMcpService } = require('../out/mcp/ApiJMcpService');

test('runner executes a real HTTP request, orders events, and redacts report data', async (t) => {
  const fixture = await createFixture(t, false);
  const runner = new LocalApiRunner();
  const started = runner.start({ collectionPath: fixture.collection, source: 'ai', environmentId: 'local', timeoutMs: 5000 });
  const snapshot = await waitForTerminal(() => runner.get(started.runId));

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 2, assertionsFailed: 0 });
  assert.deepEqual(snapshot.events.map((event) => event.sequence), snapshot.events.map((_event, index) => index + 1));
  assert.deepEqual(snapshot.events.map((event) => event.type), [
    'run_started', 'request_started', 'response_received', 'assertion_completed',
    'assertion_completed', 'request_completed', 'run_completed'
  ]);
  const report = await fs.readFile(snapshot.reportPath, 'utf8');
  assert.doesNotMatch(report, /super-secret|session-secret/);
  assert.match(report, /REDACTED/);
  assert.match(report, /"status": "completed"/);
});

test('runner cancellation reaches a terminal cancelled event', async (t) => {
  const fixture = await createFixture(t, true);
  const runner = new LocalApiRunner();
  const started = runner.start({ collectionPath: fixture.collection, source: 'human', environmentId: 'local', timeoutMs: 5000 });
  await waitUntil(() => runner.get(started.runId).events.some((event) => event.type === 'request_started'));
  assert.equal(runner.cancel(started.runId).accepted, true);
  const snapshot = await waitForTerminal(() => runner.get(started.runId));
  assert.equal(snapshot.status, 'cancelled');
  assert.equal(snapshot.events.at(-1).type, 'run_cancelled');
});

test('generated AI test assertions execute while internal provenance files are ignored', async (t) => {
  const fixture = await createFixture(t, false);
  const model = {
    info: { name: 'approved AI draft', type: 'http' },
    http: { method: 'GET', url: '{{baseUrl}}/echo' },
    extensions: { 'api-j': { draftId: '12345678-1234-4234-9234-123456789abc', source: 'ai', testDraftAssertions: [
      { kind: 'status', status: 200 },
      { kind: 'schema', schema: { type: 'object', required: ['id', 'ok'], properties: { id: { type: 'integer', minimum: 1 }, ok: { type: 'boolean' }, page: { type: 'integer', maximum: 10 } } } },
      { kind: 'required', paths: ['id', 'ok'] },
      { kind: 'boundary', path: 'page', operator: 'between', value: [1, 10] },
    ] } },
  };
  await fs.writeFile(path.join(fixture.collection, 'approved.yml'), JSON.stringify(model));
  await fs.mkdir(path.join(fixture.collection, '.api-j', 'drafts'), { recursive: true });
  await fs.writeFile(path.join(fixture.collection, '.api-j', 'drafts', 'unapproved.yml'), JSON.stringify(model));
  const runner = new LocalApiRunner();
  const started = runner.start({ collectionPath: fixture.collection, source: 'ai', target: { type: 'request', path: 'approved.yml' }, environmentId: 'local' });
  const snapshot = await waitForTerminal(() => runner.get(started.runId));
  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 4, assertionsFailed: 0 });

  const collectionRun = runner.start({ collectionPath: fixture.collection, source: 'ai', target: { type: 'collection' }, environmentId: 'local' });
  const collectionSnapshot = await waitForTerminal(() => runner.get(collectionRun.runId));
  assert.equal(collectionSnapshot.stats.total, 2);
});

test('generated authentication-failure assertion executes through the AI runner', async (t) => {
  const fixture = await createFixture(t, false);
  const model = {
    info: { name: 'auth failure', type: 'http' },
    http: { method: 'GET', url: '{{baseUrl}}/unauthorized' },
    extensions: { 'api-j': { draftId: '12345678-1234-4234-9234-123456789abc', source: 'ai', testDraftAssertions: [{ kind: 'auth-failure', statuses: [401, 403] }] } },
  };
  await fs.writeFile(path.join(fixture.collection, 'auth-failure.yml'), JSON.stringify(model));
  const runner = new LocalApiRunner();
  const started = runner.start({ collectionPath: fixture.collection, source: 'ai', target: { type: 'request', path: 'auth-failure.yml' }, environmentId: 'local' });
  const snapshot = await waitForTerminal(() => runner.get(started.runId));
  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 1, assertionsFailed: 0 });
  assert.equal(snapshot.events.find((event) => event.type === 'assertion_completed').payload.passed, true);
});

test('T04-T06 use the MCP-owned local runner for run, incremental polling, and cancellation', async (t) => {
  const fixture = await createFixture(t, true);
  const authorizationFile = path.join(fixture.root, 'authorized-roots.json');
  await fs.writeFile(authorizationFile, JSON.stringify({ schemaVersion: 1, roots: [{ path: fixture.root, authorizedAt: new Date().toISOString(), source: 'vscode' }] }));
  const service = new ApiJMcpService({ authorizationFile, dataDirectory: path.join(fixture.root, 'data') });
  const started = await service.callTool('run_api_tests', {
    collectionPath: fixture.collection,
    target: { type: 'request', path: 'request.yml' },
    environmentId: 'local',
    timeoutMs: 5000,
  });
  const snapshot = await waitForTerminal(() => service.callTool('get_test_run', { runId: started.runId, includeEvents: true }));
  assert.equal(snapshot.status, 'completed');
  const tail = await service.callTool('get_test_run', { runId: started.runId, afterSequence: snapshot.events.length - 1, includeEvents: true });
  assert.equal(tail.events.length, 1);
  assert.equal(tail.events[0].type, 'run_completed');

  const toCancel = await service.callTool('run_api_tests', {
    collectionPath: fixture.collection,
    target: { type: 'collection' },
    environmentId: 'local',
    timeoutMs: 5000,
  });
  const cancellation = await service.callTool('cancel_test_run', { runId: toCancel.runId });
  assert.equal(cancellation.accepted, true);
  const cancelled = await waitForTerminal(() => service.callTool('get_test_run', { runId: toCancel.runId, includeEvents: true }));
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.events.at(-1).type, 'run_cancelled');

});

test('MCP run can wait and return a compact terminal summary in one call', async (t) => {
  const fixture = await createFixture(t, false);
  const authorizationFile = path.join(fixture.root, 'authorized-roots.json');
  await fs.writeFile(authorizationFile, JSON.stringify({ schemaVersion: 1, roots: [{ path: fixture.root, authorizedAt: new Date().toISOString(), source: 'vscode' }] }));
  const service = new ApiJMcpService({ authorizationFile, dataDirectory: path.join(fixture.root, 'data') });
  const completed = await service.callTool('run_api_tests', {
    collectionPath: fixture.collection,
    target: { type: 'request', path: 'request.yml' },
    environmentId: 'local',
    timeoutMs: 5000,
    waitForCompletionMs: 5000,
  });
  assert.equal(completed.status, 'completed');
  assert.equal(completed.stats.passed, 1);
  assert.equal('events' in completed, false);
  const compact = await service.callTool('get_test_run', { runId: completed.runId });
  assert.equal(compact.status, 'completed');
  assert.equal('events' in compact, false);
});

async function createFixture(t, slow) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-run-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const collection = path.join(root, 'collection');
  await fs.mkdir(path.join(collection, 'environments'), { recursive: true });
  const server = http.createServer(async (request, response) => {
    if (slow) await new Promise((resolve) => setTimeout(resolve, 2000));
    if (request.url === '/unauthorized') response.statusCode = 401;
    response.setHeader('content-type', 'application/json');
    response.setHeader('set-cookie', 'session=session-secret');
    response.end(JSON.stringify({ id: 1, page: 5, ok: true, auth: request.headers.authorization }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  await fs.writeFile(path.join(collection, 'environments', 'local.yml'), `variables:\n  - name: baseUrl\n    value: http://127.0.0.1:${port}\n  - name: apiToken\n    value: super-secret\n`);
  await fs.writeFile(path.join(collection, 'request.yml'), `info:\n  name: local request\n  type: http\nhttp:\n  method: GET\n  url: '{{baseUrl}}/echo?token={{apiToken}}'\n  headers:\n    - name: Authorization\n      value: Bearer {{apiToken}}\nruntime:\n  assertions:\n    - expression: res.status\n      operator: eq\n      value: 200\n    - expression: res.body\n      operator: contains\n      value: '\"ok\":true'\n`);
  return { root, collection };
}

async function waitForTerminal(read, timeoutMs = 8000) {
  let snapshot;
  await waitUntil(async () => {
    snapshot = await read();
    return ['completed', 'cancelled', 'failed'].includes(snapshot.status);
  }, timeoutMs);
  return snapshot;
}

async function waitUntil(predicate, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('test wait timed out');
}
