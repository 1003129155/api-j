const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const executable = path.join(projectRoot, 'resources/runtime/win32-x64/api-j-cli.exe');
const fixture = path.resolve(projectRoot, '../api-j-integration/fixtures/spring-mvc');

async function main() {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-cli-test-'));
  const workspace = path.join(temporaryRoot, 'workspace');
  const collection = path.join(workspace, 'api-tests');
  const server = http.createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify([{ id: 1, email: 'cli@example.test', displayName: 'CLI' }]));
  });
  try {
    await fs.cp(fixture, workspace, { recursive: true, filter: (source) => !source.includes(`${path.sep}target${path.sep}`) });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const help = await execute(['--help']);
    assert.match(help.stdout, /api-J CLI 0\.2\.0/);
    const analysis = await json(['analyze', '--project', workspace, '--json']);
    assert.equal(analysis.stats.operationCount, 6);
    const preview = await json(['sync', '--project', workspace, '--collection', 'api-tests', '--base-url', `http://127.0.0.1:${port}`, '--json']);
    assert.equal(preview.applied, false);
    assert.equal(preview.counts.created, 6);
    const applied = await json(['sync', '--project', workspace, '--collection', 'api-tests', '--base-url', `http://127.0.0.1:${port}`, '--apply', '--json']);
    assert.equal(applied.writtenFiles.length, 10);
    const unchanged = await json(['sync', '--project', workspace, '--collection', 'api-tests', '--base-url', `http://127.0.0.1:${port}`, '--json']);
    assert.deepEqual(unchanged.counts, { created: 0, updated: 0, orphaned: 0, conflicts: 0, unchanged: 6 });
    const state = JSON.parse(await fs.readFile(path.join(workspace, '.api-testing/sync-state.json'), 'utf8'));
    const list = Object.values(state.entries).find((entry) => entry.relativeFile.includes('user_list_'));
    assert.ok(list);
    const run = await json(['run', '--collection', collection, '--request', list.relativeFile, '--environment', 'local', '--timeout', '5000', '--json']);
    assert.equal(run.status, 'completed');
    assert.deepEqual(run.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 0, assertionsFailed: 0 });
    assert.equal(path.dirname(run.reportPath), path.join(workspace, '.api-testing', 'reports'));
    await fs.access(run.reportPath);
    await assert.rejects(fs.access(path.join(collection, '.api-testing', 'reports')));
    process.stdout.write('Standalone CLI verified: help, 6-operation analyze, preview/apply/no-op sync, headless run, canonical report.\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function json(args) {
  const result = await execute(args);
  return JSON.parse(result.stdout);
}

function execute(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`CLI exited ${code}: ${stderr}\n${stdout}`)));
  });
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
