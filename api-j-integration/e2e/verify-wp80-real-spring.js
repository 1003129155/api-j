const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const fixture = path.join(root, 'api-j-integration/fixtures/spring-mvc');
const jar = path.join(fixture, 'target/spring-mvc-fixture-1.0.0.jar');
const { ApiJMcpService } = require(path.join(root, 'api-j-agent/out/mcp/ApiJMcpService'));
const { LocalApiRunner } = require(path.join(root, 'api-j-agent/out/run/LocalApiRunner'));

async function main() {
  await fs.access(jar);
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-real-spring-'));
  const project = path.join(temporaryRoot, 'project');
  const collectionPath = path.join(project, 'api-tests');
  const port = await reservePort();
  process.stderr.write(`[real-spring] reserved port ${port}\n`);
  let spring;
  try {
    await fs.cp(fixture, project, { recursive: true, filter: (source) => !source.includes(`${path.sep}target${path.sep}`) && !source.endsWith(`${path.sep}target`) });
    spring = spawn('java.exe', ['-jar', jar, '--server.address=127.0.0.1', `--server.port=${port}`], { windowsHide: true, stdio: 'ignore' });
    await waitForSpring(port);
    process.stderr.write('[real-spring] server ready\n');

    const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
    await fs.writeFile(authorizationFile, JSON.stringify({ schemaVersion: 1, roots: [{ path: project, authorizedAt: new Date().toISOString(), source: 'vscode' }] }));
    const service = new ApiJMcpService({ authorizationFile, dataDirectory: path.join(temporaryRoot, 'data') });
    const analysis = await service.callTool('analyze_spring_project', { projectPath: project });
    assert.equal(analysis.stats.operationCount, 6);
    const plan = await service.callTool('plan_api_workspace_sync', { analysisId: analysis.analysisId, collectionPath, baseUrl: `http://127.0.0.1:${port}` });
    await service.callTool('apply_api_workspace_sync', { planId: plan.planId });

    const syncState = JSON.parse(await fs.readFile(path.join(project, '.api-testing', 'sync-state.json'), 'utf8'));
    const listEntry = Object.entries(syncState.entries).find(([sourceKey]) => sourceKey.includes('#list('))?.[1];
    if (!listEntry) throw new Error('Real Spring list request was not generated');
    const runner = new LocalApiRunner();
    const human = runner.start({ collectionPath, source: 'human', target: { type: 'request', path: listEntry.relativeFile }, environmentId: 'local', timeoutMs: 5000 });
    const humanResult = await terminal(() => runner.get(human.runId));
    assert.equal(humanResult.status, 'completed');
    assert.equal(humanResult.stats.total, 1);
    process.stderr.write('[real-spring] human run complete\n');

    const created = await service.callTool('create_api_test', { collectionPath, test: { request: {
      name: 'Real Spring get user', method: 'GET', url: '{{baseUrl}}/api/users/9',
      assertions: [
        { kind: 'status', status: 200 },
        { kind: 'schema', schema: { type: 'object', required: ['id', 'email', 'displayName'], properties: { id: { type: 'integer' }, email: { type: 'string' }, displayName: { type: 'string' } } } },
        { kind: 'required', paths: ['id', 'email', 'displayName'] },
        { kind: 'boundary', path: 'id', operator: 'eq', value: 9 }
      ]
    } } });
    const aiRunner = new LocalApiRunner();
    const ai = aiRunner.start({ collectionPath, source: 'ai', target: { type: 'request', path: created.file }, environmentId: 'local' });
    const aiResult = await terminal(() => aiRunner.get(ai.runId));
    assert.equal(aiResult.status, 'completed');
    assert.deepEqual(aiResult.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 4, assertionsFailed: 0 });
    process.stderr.write('[real-spring] generated AI run complete\n');
    await fs.writeFile(path.join(root, 'api-j-integration/packaging/real-spring-report.json'), `${JSON.stringify({
      generatedAt: new Date().toISOString(), springBoot: '3.3.5', compiledJar: true,
      analyzedOperations: 6, syncedOperations: 6, humanRun: humanResult.stats,
      aiRun: aiResult.stats, liveEndpoint: `127.0.0.1:${port}`
    }, null, 2)}\n`);
    process.stdout.write(`Real Spring Boot chain passed: compiled jar, 6 analyzed/synced endpoints, 1 human run, 1 generated AI run, 4 assertions\n`);
  } finally {
    process.stderr.write('[real-spring] cleanup start\n');
    if (spring && spring.exitCode === null) {
      await terminateProcessTree(spring);
    }
    await fs.rm(temporaryRoot, { recursive: true, force: true });
    process.stderr.write('[real-spring] cleanup complete\n');
  }
}

async function waitForSpring(port) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const ready = await new Promise((resolve) => {
      const request = http.get(`http://127.0.0.1:${port}/api/users`, (response) => { response.resume(); resolve(response.statusCode === 200); });
      request.on('error', () => resolve(false));
      request.setTimeout(500, () => { request.destroy(); resolve(false); });
    });
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Spring Boot startup timed out');
}
async function terminateProcessTree(child) {
  if (process.platform !== 'win32') {
    child.kill('SIGKILL');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 3000))]);
    return;
  }
  const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
  await Promise.race([
    new Promise((resolve) => killer.once('exit', resolve)),
    new Promise((resolve) => setTimeout(() => { killer.kill(); resolve(); }, 5000))
  ]);
}
async function reservePort() {
  const server = http.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function terminal(read) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const value = read();
    if (['completed', 'failed', 'cancelled'].includes(value.status)) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('run timed out');
}
const watchdog = setTimeout(() => {
  process.stderr.write(`[real-spring] watchdog timeout; active handles=${process._getActiveHandles().map((handle) => handle.constructor?.name).join(',')}\n`);
  process.exit(2);
}, 45000);
main().then(
  () => { clearTimeout(watchdog); process.exit(0); },
  (error) => { clearTimeout(watchdog); process.stderr.write(`${error.stack || error}\n`); process.exit(1); }
);
