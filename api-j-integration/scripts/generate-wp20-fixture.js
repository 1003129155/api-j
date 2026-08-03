const path = require('node:path');
const fs = require('node:fs/promises');
const { SpringAnalyzer } = require('../../api-j-agent/out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument } = require('../../api-j-agent/out/analyzer/OpenApiDocumentGenerator');
const { planApiWorkspaceSync, applyApiWorkspaceSync } = require('../../api-j-agent/out/sync/ApiWorkspaceSync');

async function main() {
  const integrationRoot = path.resolve(__dirname, '..');
  const springRoot = path.join(integrationRoot, 'fixtures', 'spring-mvc');
  const projectRoot = path.join(integrationRoot, 'fixtures', 'api-workspaces', 'spring-mvc');
  const collectionPath = path.join(projectRoot, 'collection');
  const analysis = await new SpringAnalyzer().analyze(springRoot);
  if (analysis.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    throw new Error(`Spring fixture analysis failed: ${JSON.stringify(analysis.diagnostics)}`);
  }
  const openApi = generateOpenApiDocument(analysis.project);
  const plan = await planApiWorkspaceSync({ projectRoot, collectionPath, openApi });
  const result = await applyApiWorkspaceSync(plan);
  await fs.rm(path.join(projectRoot, '.api-testing', 'backups'), { recursive: true, force: true });
  process.stdout.write(`${JSON.stringify({
    planId: plan.planId,
    created: plan.created.length,
    updated: plan.updated.length,
    unchanged: plan.unchanged.length,
    writtenFiles: result.writtenFiles.length,
  })}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
