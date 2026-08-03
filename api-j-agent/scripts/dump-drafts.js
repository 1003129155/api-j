/* Exploration dump: analyzer + contract draft output for spring-drafts fixture. */
const path = require('node:path');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument } = require('../out/analyzer/OpenApiDocumentGenerator');
const { createContractDraftInput } = require('../out/draft/ContractDraftFactory');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-drafts');

(async () => {
  const result = await new SpringAnalyzer().analyze(fixtureRoot);
  const openApi = generateOpenApiDocument(result.project);
  console.log('=== STATS ===');
  console.log(JSON.stringify(result.stats, null, 2));
  console.log('=== DIAGNOSTICS ===');
  console.log(JSON.stringify(result.diagnostics, null, 2));
  console.log('=== OPERATIONS ===');
  for (const op of result.project.operations) {
    console.log(`${op.httpMethod} ${op.path}  ->  ${op.operationId}`);
  }
  console.log('=== SCHEMAS ===');
  console.log(JSON.stringify(result.project.schemas, null, 2));
  console.log('=== DRAFTS ===');
  for (const op of result.project.operations) {
    try {
      const draft = createContractDraftInput(openApi, op.operationId);
      console.log(`\n--- ${op.httpMethod} ${op.path} (${op.javaMethod}) ---`);
      console.log(JSON.stringify(draft.request, null, 2));
    } catch (error) {
      console.log(`\n--- ${op.httpMethod} ${op.path} (${op.javaMethod}) --- ERROR`);
      console.log(String(error));
    }
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
