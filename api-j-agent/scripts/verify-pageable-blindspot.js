// 临时验证脚本：跑 api-J 分析器在 spring-pageable fixture 上，打印识别结果与诊断
const path = require('node:path');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument, serializeOpenApiDocument } = require('../out/analyzer/OpenApiDocumentGenerator');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-pageable');

(async () => {
  const result = await new SpringAnalyzer().analyze(fixtureRoot);
  console.log('=== stats ===');
  console.log(JSON.stringify(result.stats, null, 2));

  console.log('\n=== operations ===');
  for (const op of result.project.operations) {
    console.log(`\n[${op.httpMethod}] ${op.path}  (${op.javaMethod})`);
    for (const p of op.parameters) {
      console.log(`   param: ${p.name} in=${p.in} required=${p.required} schema=${JSON.stringify(p.schema)}`);
    }
    if (op.requestBody) {
      console.log(`   body: ${JSON.stringify(op.requestBody)}`);
    }
    console.log(`   responses: ${JSON.stringify(op.responses)}`);
  }

  console.log('\n=== diagnostics ===');
  for (const d of result.diagnostics) {
    console.log(`[${d.code}] ${d.severity}: ${d.message}`);
  }

  console.log('\n=== generated Page schema (synthesized) ===');
  const doc = generateOpenApiDocument(result.project);
  const pageSchema = doc.components?.schemas?.['Page_OrderDto'];
  console.log(JSON.stringify(pageSchema, null, 2));
  console.log('\nOrderDto schema:');
  console.log(JSON.stringify(doc.components?.schemas?.['OrderDto'], null, 2));
})();
