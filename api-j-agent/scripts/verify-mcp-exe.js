const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseYaml, stringifyYaml } = require('../out/sync/OpenCollectionConverter');

const projectRoot = path.resolve(__dirname, '..');
const executable = path.join(projectRoot, 'resources', 'runtime', 'win32-x64', 'api-j-cli.exe');
const fixture = path.resolve(projectRoot, '..', 'api-j-integration', 'fixtures', 'spring-mvc');

async function main() {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-cli-mcp-test-'));
  const workspace = path.join(temporaryRoot, 'workspace');
  const collectionPath = path.join(workspace, 'api-tests');
  const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
  const dataDirectory = path.join(temporaryRoot, 'data');
  try {
    await fs.cp(fixture, workspace, { recursive: true });
    await fs.writeFile(authorizationFile, `${JSON.stringify({
      schemaVersion: 1,
      roots: [{ path: workspace, authorizedAt: new Date().toISOString(), source: 'vscode' }],
    }, null, 2)}\n`);
    const client = new StdioClient(executable, ['mcp',
      '--authorized-roots', authorizationFile,
      '--data-directory', dataDirectory,
    ]);
    try {
      const initialized = await client.request('initialize', { protocolVersion: '2025-11-25' });
      if (initialized.protocolVersion !== '2025-11-25') throw new Error('protocol negotiation failed');
      client.notify('notifications/initialized');
      const tools = await client.request('tools/list', {});
      if (tools.tools.length !== 7) throw new Error('tool discovery failed');
      const analysisCall = await client.request('tools/call', {
        name: 'analyze_spring_project', arguments: { projectPath: workspace },
      });
      assertToolSuccess(analysisCall, 'T01');
      if (analysisCall.structuredContent.stats.operationCount !== 6) {
        throw new Error(`T01 operation count mismatch: ${JSON.stringify(analysisCall.structuredContent)}`);
      }
      const planCall = await client.request('tools/call', {
        name: 'plan_api_workspace_sync',
        arguments: { analysisId: analysisCall.structuredContent.analysisId, collectionPath },
      });
      assertToolSuccess(planCall, 'T02');
      if (planCall.structuredContent.counts.created !== 6) throw new Error('T02 create count mismatch');
      const applyCall = await client.request('tools/call', {
        name: 'apply_api_workspace_sync', arguments: { planId: planCall.structuredContent.planId },
      });
      assertToolSuccess(applyCall, 'T03');
      if (applyCall.structuredContent.writtenFileCount !== 10) throw new Error('T03 write count mismatch');
      await fs.access(path.join(collectionPath, 'opencollection.yml'));

      const state = JSON.parse(await fs.readFile(path.join(workspace, '.api-testing/sync-state.json'), 'utf8'));
      const sourceKey = Object.keys(state.entries).find((key) => key.includes('#list('));
      const requestPath = path.join(collectionPath, state.entries[sourceKey].relativeFile);
      const localRequest = parseYaml(await fs.readFile(requestPath, 'utf8'));
      localRequest.http.headers[0].disabled = false;
      await fs.writeFile(requestPath, stringifyYaml(localRequest), 'utf8');
      const controllerPath = path.join(workspace, 'src/main/java/internal/apij/fixture/api/UserController.java');
      const controller = await fs.readFile(controllerPath, 'utf8');
      await fs.writeFile(controllerPath, controller.replace('required = false', 'required = true'), 'utf8');
      const changedAnalysis = await client.request('tools/call', {
        name: 'analyze_spring_project', arguments: { projectPath: workspace },
      });
      assertToolSuccess(changedAnalysis, 'T01 conflict setup');
      const conflictPlan = await client.request('tools/call', {
        name: 'plan_api_workspace_sync',
        arguments: { analysisId: changedAnalysis.structuredContent.analysisId, collectionPath },
      });
      assertToolSuccess(conflictPlan, 'T02 conflict setup');
      if (conflictPlan.structuredContent.counts.conflicts !== 1) throw new Error('T02 conflict count mismatch');
      const conflictItem = conflictPlan.structuredContent.items.find((item) => item.status === 'conflict');
      const conflictApply = await client.request('tools/call', {
        name: 'apply_api_workspace_sync',
        arguments: {
          planId: conflictPlan.structuredContent.planId,
          conflictDecisions: { [conflictItem.sourceKey]: 'local' },
        },
      });
      assertToolSuccess(conflictApply, 'T03 conflict resolution');
      process.stdout.write('Standalone MCP T01 -> T02 -> T03 verified (6 APIs, 10 files, conflict resolution).\n');
    } finally {
      await client.close();
    }
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

function assertToolSuccess(result, name) {
  if (result.isError) throw new Error(`${name} failed: ${result.content?.[0]?.text}`);
}

class StdioClient {
  constructor(command, args) {
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buffered = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      buffered += chunk;
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const message = JSON.parse(line);
        const callback = this.pending.get(message.id);
        if (!callback) continue;
        this.pending.delete(message.id);
        message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result);
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => { this.stderr += chunk; });
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}; stderr=${this.stderr}`)), 15000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  notify(method) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  }

  async close() {
    this.child.kill();
    await new Promise((resolve) => this.child.once('exit', resolve));
    if (this.stderr.trim()) throw new Error(`MCP wrote unexpected stderr: ${this.stderr}`);
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
