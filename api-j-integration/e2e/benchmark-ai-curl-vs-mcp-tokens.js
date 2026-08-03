const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const executable = path.join(root, 'api-j-agent/resources/runtime/win32-x64/api-j-cli.exe');
const fixture = path.join(root, 'api-j-integration/fixtures/spring-mvc');
const reportFile = path.join(root, 'api-j-integration/packaging/ai-curl-vs-mcp-token-report.json');

const addedMethod = `
    /** Return a stable snapshot of one user. */
    @GetMapping("/{id}/snapshot")
    public UserResponse snapshot(@PathVariable long id) {
        return new UserResponse(id, "snapshot@example.test", "Snapshot User");
    }
`;

const responseRecord = 'public record UserResponse(long id, String email, String displayName) {}';

const traditionalPrompt = `You are writing a regression test for one newly added Spring MVC endpoint.
Return one executable PowerShell script that uses curl.exe and verifies:
1. HTTP status is 200.
2. JSON has id, email, and displayName.
3. id is exactly 2.
Do not use external test libraries.

New controller method:
${addedMethod}
Response record:
${responseRecord}
Base URL is provided in $baseUrl.`;

const traditionalAiOutput = `$baseUrl = $env:baseUrl
$resultFile = [System.IO.Path]::GetTempFileName()
$status = curl.exe -sS -o $resultFile -w "%{http_code}" "$baseUrl/api/users/2/snapshot"
if ($LASTEXITCODE -ne 0) { throw "curl failed with exit code $LASTEXITCODE" }
if ([int]$status -ne 200) { throw "expected HTTP 200, got $status" }
$body = Get-Content -LiteralPath $resultFile -Raw | ConvertFrom-Json
if ($null -eq $body.id -or $null -eq $body.email -or $null -eq $body.displayName) { throw "required response field is missing" }
if ([long]$body.id -ne 2) { throw "id must be 2" }
Remove-Item -LiteralPath $resultFile -Force
[pscustomobject]@{ passed = $true; status = [int]$status; id = [long]$body.id } | ConvertTo-Json -Compress`;

async function main() {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-token-benchmark-'));
  const project = path.join(temporaryRoot, 'spring-project');
  const collectionPath = path.join(project, 'api-tests');
  const authorizationFile = path.join(temporaryRoot, 'authorized-roots.json');
  const dataDirectory = path.join(temporaryRoot, 'mcp-data');
  const traditionalScript = path.join(temporaryRoot, 'traditional-curl-test.ps1');
  const calls = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    response.setHeader('content-type', 'application/json');
    if (url.pathname === '/api/users/2/snapshot') {
      response.end(JSON.stringify({ id: 2, email: 'snapshot@example.test', displayName: 'Snapshot User' }));
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: 'not found' }));
  });
  let client;
  try {
    await fs.cp(fixture, project, { recursive: true, filter: (source) => !source.includes(`${path.sep}target${path.sep}`) && !source.endsWith(`${path.sep}target`) });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    await fs.writeFile(authorizationFile, `${JSON.stringify({ schemaVersion: 1, roots: [{ path: project, authorizedAt: new Date().toISOString(), source: 'vscode' }] }, null, 2)}\n`);
    client = new StdioClient(executable, ['mcp', '--authorized-roots', authorizationFile, '--data-directory', dataDirectory]);
    await client.request('initialize', { protocolVersion: '2025-11-25' });
    client.notify('notifications/initialized');
    const discovery = await client.request('tools/list', {});

    // Establish an already-synchronized project. This is reported separately from the incremental comparison.
    const baselinePlan = await tool(client, 'plan_api_workspace_sync', { projectPath: project, collectionPath, locale: 'en-US', baseUrl }, calls, 'setup');
    await tool(client, 'apply_api_workspace_sync', { planId: baselinePlan.planId }, calls, 'setup');

    // Simulate the developer adding exactly one endpoint after the baseline was synchronized.
    const controllerFile = path.join(project, 'src/main/java/internal/apij/fixture/api/UserController.java');
    let controller = await fs.readFile(controllerFile, 'utf8');
    controller = controller.replace(
      '    public void delete(@PathVariable long id) {\n    }\n\n    public record CreateUserRequest',
      `    public void delete(@PathVariable long id) {\n    }\n${addedMethod}\n    public record CreateUserRequest`
    );
    await fs.writeFile(controllerFile, controller, 'utf8');

    // A: traditional AI-authored curl regression test.
    await fs.writeFile(traditionalScript, traditionalAiOutput, 'utf8');
    const traditionalExecution = await executePowerShell(traditionalScript, baseUrl);
    const traditionalFeedback = JSON.stringify({ exitCode: traditionalExecution.code, stdout: traditionalExecution.stdout.trim(), stderr: traditionalExecution.stderr.trim() });
    assert.equal(traditionalExecution.code, 0, traditionalFeedback);
    assert.equal(JSON.parse(traditionalExecution.stdout).passed, true);

    // B: AI drives the incremental MCP workflow; api-J generates the contract test locally.
    const plan = await tool(client, 'plan_api_workspace_sync', { projectPath: project, collectionPath }, calls, 'generation');
    assert.equal(plan.counts.created, 1);
    assert.equal(plan.counts.orphaned, 0);
    assert.equal(plan.counts.conflicts, 0);
    assert.equal(plan.counts.created + plan.counts.updated + plan.counts.unchanged, 7);
    const createdChange = plan.items.find((item) => item.status === 'created');
    assert.ok(createdChange, 'new snapshot endpoint was not synchronized');
    const operationId = createdChange.operationId;
    const applied = await tool(client, 'apply_api_workspace_sync', {
      planId: plan.planId,
      contractDrafts: [{ operationId, parameterValues: { id: '2' } }],
    }, calls, 'generation');
    const created = applied.drafts[0];
    assert.equal(created.status, 'ready');

    const completed = await tool(client, 'run_api_tests', {
      collectionPath,
      testId: created.testId,
      environmentId: 'local',
      timeoutMs: 5000,
      waitForCompletionMs: 5000,
    }, calls, 'execution');
    assert.equal(completed.status, 'completed');
    assert.deepEqual(completed.stats, { total: 1, completed: 1, passed: 1, failed: 0, assertionsPassed: 5, assertionsFailed: 0 });

    const traditional = {
      generationInput: measure(traditionalPrompt),
      modelAuthoredOutput: measure(traditionalAiOutput),
      executionFeedback: measure(traditionalFeedback),
    };
    traditional.generationTotal = addMeasures(traditional.generationInput, traditional.modelAuthoredOutput);
    traditional.endToEndTotal = addMeasures(traditional.generationTotal, traditional.executionFeedback);

    const mcpGeneration = summarizeCalls(calls.filter((item) => item.phase === 'generation'));
    const mcpExecution = summarizeCalls(calls.filter((item) => item.phase === 'execution'));
    const mcpSetup = summarizeCalls(calls.filter((item) => item.phase === 'setup'));
    const toolDefinitionOverhead = measure(JSON.stringify(discovery.tools));
    const mcpWithoutDiscovery = addMeasures(mcpGeneration.total, mcpExecution.total);
    const mcpWithDiscovery = addMeasures(mcpWithoutDiscovery, toolDefinitionOverhead);

    const report = {
      generatedAt: new Date().toISOString(),
      scenario: 'One newly added GET /api/users/2/snapshot endpoint in an already synchronized Spring project',
      methodology: {
        execution: 'Both generated tests were executed against the same local deterministic HTTP endpoint.',
        tokenAccounting: 'Estimated tokens, not provider billing usage. Estimate = non-CJK UTF-8 bytes / 4 + one token per CJK/kana character, rounded up.',
        counted: 'Traditional prompt, AI-authored script, execution feedback; MCP tool arguments, structured results, and optional one-time 7-tool discovery schema.',
        excluded: 'Shared system prompt, final natural-language summary, transport envelopes, cached prefixes, and local files written without model I/O.',
      },
      outcome: {
        traditionalCurl: { passed: true, assertionCategories: 4 },
        mcp: {
          passed: true,
          assertions: completed.stats.assertionsPassed,
          syncCounts: plan.counts,
          syncItems: plan.items.map((item) => ({ status: item.status, operationId: item.operationId })),
          writtenFiles: applied.writtenFileCount,
        },
      },
      traditional,
      mcp: {
        oneTimeToolDefinitionOverhead: toolDefinitionOverhead,
        baselineSetupNotPartOfIncrementalComparison: mcpSetup,
        incrementalGeneration: mcpGeneration,
        executionAndFeedback: mcpExecution,
        incrementalTotalWithoutToolDiscovery: mcpWithoutDiscovery,
        incrementalTotalWithOneTimeToolDiscovery: mcpWithDiscovery,
        locallyGeneratedArtifacts: [`requests/${operationId}.yml`, created.file, path.relative(project, completed.reportPath).replace(/\\/g, '/')],
      },
      comparison: {
        generationEstimatedTokenRatioMcpToCurl: round(mcpGeneration.total.estimatedTokens / traditional.generationTotal.estimatedTokens),
        endToEndEstimatedTokenRatioWithoutDiscovery: round(mcpWithoutDiscovery.estimatedTokens / traditional.endToEndTotal.estimatedTokens),
        endToEndEstimatedTokenRatioWithDiscovery: round(mcpWithDiscovery.estimatedTokens / traditional.endToEndTotal.estimatedTokens),
        modelAuthoredEstimatedTokens: {
          traditionalCurlScript: traditional.modelAuthoredOutput.estimatedTokens,
          mcpToolArguments: addMeasures(mcpGeneration.arguments, mcpExecution.arguments).estimatedTokens,
        },
      },
      interpretation: [
        'For one small endpoint, MCP is not token-free: tool arguments and compact structured results still consume model tokens.',
        'The one-time tool schema is amortized across a chat/session and should not be charged to every endpoint.',
        'MCP creates and updates collection YAML, test assertions, metadata, and reports locally; those artifact bytes are not model output tokens.',
        'Traditional curl can be cheaper for a single trivial endpoint, but it provides no synchronized project model, stable regression collection, or structured report unless the AI writes more code.',
      ],
    };
    await fs.writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    if (client) await client.close();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function tool(client, name, args, calls, phase) {
  const result = await client.request('tools/call', { name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
  calls.push({ phase, name, arguments: args, result: result.structuredContent });
  return result.structuredContent;
}

function summarizeCalls(items) {
  const argumentsMeasure = measure(items.map((item) => JSON.stringify({ name: item.name, arguments: item.arguments })).join('\n'));
  const resultsMeasure = measure(items.map((item) => JSON.stringify({ name: item.name, result: item.result })).join('\n'));
  return {
    calls: items.map((item) => item.name),
    perCall: items.map((item) => {
      const arguments = measure(JSON.stringify({ name: item.name, arguments: item.arguments }));
      const structuredResult = measure(JSON.stringify({ name: item.name, result: item.result }));
      return { name: item.name, arguments, structuredResult, total: addMeasures(arguments, structuredResult) };
    }),
    arguments: argumentsMeasure,
    structuredResults: resultsMeasure,
    total: addMeasures(argumentsMeasure, resultsMeasure),
  };
}

function measure(text) {
  const cjk = [...text].filter((character) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(character)).length;
  const other = [...text].filter((character) => !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(character)).join('');
  return {
    utf8Bytes: Buffer.byteLength(text, 'utf8'),
    characters: [...text].length,
    estimatedTokens: Math.ceil(Buffer.byteLength(other, 'utf8') / 4 + cjk),
  };
}

function addMeasures(...values) {
  return values.reduce((total, value) => ({
    utf8Bytes: total.utf8Bytes + value.utf8Bytes,
    characters: total.characters + value.characters,
    estimatedTokens: total.estimatedTokens + value.estimatedTokens,
  }), { utf8Bytes: 0, characters: 0, estimatedTokens: 0 });
}

function round(value) { return Math.round(value * 100) / 100; }

function executePowerShell(script, baseUrl) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      env: { ...process.env, baseUrl }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, stdout, stderr }));
  });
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
