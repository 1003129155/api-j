/**
 * Generate a self-contained Swagger UI HTML that inlines an OpenAPI JSON spec.
 * The produced HTML works by double-clicking (no local server needed), because
 * the spec is embedded directly instead of being fetched over file://.
 *
 * Usage: node scripts/render-swagger-html.js <input-openapi.json> <output.html>
 */
const fs = require('node:fs');
const path = require('node:path');

const [, , inputArg, outputArg] = process.argv;
const defaultDir = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-drafts');
const input = path.resolve(inputArg || path.join(defaultDir, 'expected-openapi.json'));
const output = path.resolve(outputArg || path.join(defaultDir, 'swagger-ui.html'));

const spec = JSON.parse(fs.readFileSync(input, 'utf8'));
const serialized = JSON.stringify(spec).replace(/</g, '\\u003c');

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>api-J OpenAPI — Swagger UI</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    html { box-sizing: border-box; overflow-y: scroll; }
    body { margin: 0; background: #fafafa; }
    #swagger-ui { display: flex; flex-direction: column; min-height: 100vh; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.onload = function () {
      var spec = ${serialized};
      window.ui = SwaggerUIBundle({
        spec: spec,
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [SwaggerUIBundle.presets.apis]
      });
    };
  </script>
</body>
</html>
`;

fs.writeFileSync(output, html, 'utf8');
console.log(`wrote ${output} (${html.length} bytes)`);
