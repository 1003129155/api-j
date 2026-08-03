const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const workspaceRoot = path.resolve(__dirname, '../..');
const fixtureRoot = path.join(workspaceRoot, 'api-j-integration/fixtures/spring-mvc');
const { ApiJMcpService } = require(path.join(workspaceRoot, 'api-j-agent/out/mcp/ApiJMcpService'));
const { LocalApiRunner } = require(path.join(workspaceRoot, 'api-j-agent/out/run/LocalApiRunner'));

async function main() {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-wp80-'));
  const projectRoot = path.join(temporaryRoot, 'spring-pilot');
  const outside = path.join(temporaryRoot, 'outside');
  const attemptedHosts = [];
  const originalConnect = net.Socket.prototype.connect;
  let server;
  try {
    await fs.cp(fixtureRoot, projectRoot, { recursive: true });
    await fs.mkdir(outside);
    net.Socket.prototype.connect = function (...args) {
      const options = typeof args[0] === 'object' ? args[0] : { port: args[0], host: args[1] };
      const host = options.host || 'localhost';
      attemptedHosts.push(String(host));
      if (!isLoopback(host)) throw new Error(`OFFLINE_EGRESS_BLOCKED: ${host}`);
      return originalConnect.apply(this, args);
    };

    const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
    const dataDirectory = path.join(temporaryRoot, 'data');
    await fs.writeFile(authorizationFile, JSON.stringify({
      schemaVersion: 1,
      roots: [{ path: projectRoot, authorizedAt: new Date().toISOString(), source: 'vscode' }]
    }));
    const service = new ApiJMcpService({ authorizationFile, dataDirectory });

    for (const malicious of [outside, path.join(projectRoot, '..', 'outside'), `${outside};calc.exe`, `${outside} && whoami`]) {
      await assert.rejects(service.callTool('analyze_spring_project', { projectPath: malicious }), /MCP_PATH_NOT_AUTHORIZED/);
    }
    assert.equal(await exists(path.join(temporaryRoot, 'calc.exe')), false);

    const analysis = await service.callTool('analyze_spring_project', { projectPath: projectRoot });
    assert.equal(analysis.stats.operationCount, 6);
    const collectionPath = path.join(projectRoot, 'api-tests');
    const plan = await service.callTool('plan_api_workspace_sync', { analysisId: analysis.analysisId, collectionPath });
    await service.callTool('apply_api_workspace_sync', { planId: plan.planId });

    server = http.createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.setHeader('set-cookie', 'session=wp80-secret');
      response.end('{"id":9,"name":"offline"}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    await fs.writeFile(path.join(collectionPath, 'environments', 'local.yml'), `variables:\n  - name: baseUrl\n    value: http://127.0.0.1:${port}\n  - name: apiToken\n    value: wp80-secret\n`);

    const humanRunner = new LocalApiRunner();
    const human = humanRunner.start({ collectionPath, source: 'human', target: { type: 'collection' }, environmentId: 'local' });
    const humanResult = await terminal(() => humanRunner.get(human.runId));
    assert.equal(humanResult.status, 'completed');

    const created = await service.callTool('create_api_test', {
      collectionPath,
      test: { request: {
        name: 'WP80 approved AI contract', method: 'GET', url: '{{baseUrl}}/users/9',
        headers: [{ name: 'Authorization', value: '{{apiToken}}' }],
        assertions: [{ kind: 'status', status: 200 }, { kind: 'required', paths: ['id', 'name'] }]
      } }
    });
    const aiRunner = new LocalApiRunner();
    const ai = aiRunner.start({ collectionPath, source: 'ai', target: { type: 'request', path: created.file }, environmentId: 'local' });
    const aiResult = await terminal(() => aiRunner.get(ai.runId));
    assert.equal(aiResult.status, 'completed');
    const reports = `${await fs.readFile(humanResult.reportPath, 'utf8')}\n${await fs.readFile(aiResult.reportPath, 'utf8')}`;
    assert.doesNotMatch(reports, /wp80-secret/);

    const audit = await fs.readFile(path.join(dataDirectory, 'audit', 'rejected-tools.jsonl'), 'utf8');
    assert.equal(audit.trim().split(/\r?\n/).length, 4);
    assert.doesNotMatch(audit, /calc\.exe|whoami|outside/);
    assert.equal(attemptedHosts.every(isLoopback), true);
    process.stdout.write(`WP80 offline security chain passed: analyze=6, sync=${plan.counts.created}, human=${humanResult.stats.total}, ai=${aiResult.stats.total}, egress=${[...new Set(attemptedHosts)].join(',')}\n`);
  } finally {
    net.Socket.prototype.connect = originalConnect;
    if (server) await new Promise((resolve) => server.close(resolve));
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

const isLoopback = (host) => ['localhost', '127.0.0.1', '::1'].includes(String(host).toLowerCase());
const exists = async (file) => fs.access(file).then(() => true, () => false);
async function terminal(read) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const value = read();
    if (['completed', 'cancelled', 'failed'].includes(value.status)) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('WP80 run timed out');
}

main().catch((error) => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });
