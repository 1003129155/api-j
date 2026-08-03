const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const chokidar = require('../../api-j-desktop/node_modules/chokidar');
const { SpringAnalyzer } = require('../../api-j-agent/out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument } = require('../../api-j-agent/out/analyzer/OpenApiDocumentGenerator');
const { planApiWorkspaceSync, applyApiWorkspaceSync } = require('../../api-j-agent/out/sync/ApiWorkspaceSync');

async function main() {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'api-j-watcher-'));
  const collectionPath = path.join(projectRoot, 'collection');
  let watcher;
  try {
    const springRoot = path.resolve(__dirname, '../fixtures/spring-mvc');
    const analysis = await new SpringAnalyzer().analyze(springRoot);
    const openApi = generateOpenApiDocument(analysis.project);
    await applyApiWorkspaceSync(await planApiWorkspaceSync({ projectRoot, collectionPath, openApi }));

    const changed = structuredClone(openApi);
    changed.paths['/api/users/{id}'].get.summary = 'Watcher refresh proof';
    const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi: changed });
    const target = plan.writes.find((write) => write.relativePath.includes('user_get_'))?.absolutePath;
    assert.ok(target);

    const observed = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for collection watcher event')), 5000);
      watcher = chokidar.watch(collectionPath, {
        ignoreInitial: true,
        awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 10 },
      });
      watcher.on('all', (event, changedPath) => {
        if (path.resolve(changedPath) === path.resolve(target) && ['add', 'change', 'unlink'].includes(event)) {
          clearTimeout(timer);
          resolve(event);
        }
      });
    });
    await new Promise((resolve) => watcher.on('ready', resolve));
    await applyApiWorkspaceSync(plan);
    const event = await observed;
    process.stdout.write(`${JSON.stringify({ event, file: path.basename(target) })}\n`);
  } finally {
    await watcher?.close();
    await fs.rm(projectRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
