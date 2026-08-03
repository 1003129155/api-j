const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { updateKiroMcpConfig } = require('../out/host/KiroMcpConfig');
const { RuntimeResourceManager } = require('../out/host/RuntimeResourceManager');
const { conflictChoiceToDecision, formatSyncPlanPreview } = require('../out/host/SyncPreview');
const { AuthorizedRoots } = require('../out/mcp/AuthorizedRoots');

test('Kiro config merge preserves unrelated servers and api-j custom fields', async () => {
  await withTempDirectory(async (root) => {
    const configPath = path.join(root, '.kiro/settings/mcp.json');
    const original = {
      telemetry: false,
      mcpServers: {
        existing: { command: 'existing.exe', args: ['--keep'], disabledTools: ['dangerous'] },
        'api-j': {
          command: 'old.exe',
          args: [],
          disabledTools: ['future_tool'],
          customSetting: { keep: true },
          autoApprove: ['apply_api_workspace_sync'],
        },
      },
    };
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, `${JSON.stringify(original, null, 2)}\n`, 'utf8');

    const result = await updateKiroMcpConfig(configPath, 'C:\\api-J\\extension\\api-j-cli.exe', ['mcp', '--authorized-roots', 'roots.json']);
    const updated = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(result.changed, true);
    assert.equal(typeof result.backupPath, 'string');
    assert.deepEqual(JSON.parse(await fs.readFile(result.backupPath, 'utf8')), original);
    assert.deepEqual(updated.mcpServers.existing, original.mcpServers.existing);
    assert.deepEqual(updated.mcpServers['api-j'].disabledTools, ['future_tool']);
    assert.deepEqual(updated.mcpServers['api-j'].customSetting, { keep: true });
    assert.deepEqual(updated.mcpServers['api-j'].autoApprove, [
      'analyze_spring_project',
      'plan_api_workspace_sync',
      'create_api_test',
    ]);
    assert.equal(updated.mcpServers['api-j'].autoApprove.includes('apply_api_workspace_sync'), false);
  });
});

test('invalid Kiro JSON is rejected without overwrite or backup', async () => {
  await withTempDirectory(async (root) => {
    const configPath = path.join(root, 'mcp.json');
    await fs.writeFile(configPath, '{ invalid', 'utf8');
    await assert.rejects(updateKiroMcpConfig(configPath, 'api-j-cli.exe', ['mcp']), /KIRO_MCP_CONFIG_INVALID/);
    assert.equal(await fs.readFile(configPath, 'utf8'), '{ invalid');
    assert.deepEqual(await fs.readdir(root), ['mcp.json']);
  });
});

test('runtime uses the CLI bundled in the extension and preserves user data separately', async () => {
  await withTempDirectory(async (root) => {
    const extension = path.join(root, 'extension');
    const home = path.join(root, 'local', 'api-J');
    const cliSource = path.join(extension, 'resources/runtime/win32-x64/api-j-cli.exe');
    await fs.mkdir(path.dirname(cliSource), { recursive: true });
    await fs.writeFile(cliSource, 'cli-v1');
    const manager = new RuntimeResourceManager(extension, home);
    const paths = await manager.release();
    await fs.writeFile(path.join(paths.dataDirectory, 'user-data.json'), '{}');
    await manager.release();
    assert.equal(await fs.readFile(paths.cliExecutable, 'utf8'), 'cli-v1');
    assert.equal(await fs.readFile(path.join(paths.dataDirectory, 'user-data.json'), 'utf8'), '{}');
    assert.equal(paths.runtimeDirectory, path.dirname(cliSource));
    assert.equal(paths.authorizationFile, path.join(home, 'authorized-roots.json'));
  });
});

test('authorization manifest is shared, idempotent, and enforces descendants only', async () => {
  await withTempDirectory(async (root) => {
    const workspace = path.join(root, 'workspace');
    const outside = path.join(root, 'outside');
    const manifest = path.join(root, 'authorized-roots.json');
    await fs.mkdir(workspace);
    await fs.mkdir(outside);
    const authorized = new AuthorizedRoots(manifest);
    await authorized.authorize(workspace, 'vscode');
    await authorized.authorize(workspace, 'kiro');
    assert.equal((await authorized.list()).length, 1);
    assert.equal(await authorized.assertAuthorized(path.join(workspace, 'new', 'collection')), path.join(workspace, 'new', 'collection'));
    await assert.rejects(authorized.assertAuthorized(outside), /MCP_PATH_NOT_AUTHORIZED/);
  });
});

test('authorization rejects a junction that escapes an authorized workspace', async (t) => {
  await withTempDirectory(async (root) => {
    const workspace = path.join(root, 'workspace');
    const outside = path.join(root, 'outside');
    const junction = path.join(workspace, 'escaped');
    const manifest = path.join(root, 'authorized-roots.json');
    await fs.mkdir(workspace);
    await fs.mkdir(outside);
    try {
      await fs.symlink(outside, junction, 'junction');
    } catch (error) {
      if (error.code === 'EPERM') {
        t.skip('junction creation is unavailable on this Windows policy');
        return;
      }
      throw error;
    }
    const authorized = new AuthorizedRoots(manifest);
    await authorized.authorize(workspace, 'vscode');
    await assert.rejects(authorized.assertAuthorized(junction), /MCP_PATH_NOT_AUTHORIZED/);
  });
});

test('sync preview exposes only review summaries and maps explicit conflict choices', () => {
  const preview = formatSyncPlanPreview({
    planId: 'plan-1',
    collectionPath: 'C:\\project\\api-tests',
    created: [{ operationId: 'createUser', relativeFile: 'users/create.yml', summary: 'Create user' }],
    updated: [],
    orphaned: [],
    unchanged: [],
    conflicts: [{
      sourceKey: 'secret-source-key',
      operationId: 'listUsers',
      relativeFile: 'users/list.yml',
      summary: 'List users',
      fields: ['$.http.headers[X-Tenant-Id]'],
    }],
    writes: [{ relativePath: 'users/create.yml' }],
  });
  assert.match(preview, /同步预览/);
  assert.match(preview, /Create user/);
  assert.match(preview, /http\.headers/);
  assert.doesNotMatch(preview, /secret-source-key/);
  assert.equal(conflictChoiceToDecision('保留本地'), 'local');
  assert.equal(conflictChoiceToDecision('使用生成内容'), 'generated');
  assert.equal(conflictChoiceToDecision('取消'), undefined);
});

async function withTempDirectory(callback) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-host-'));
  try {
    await callback(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
