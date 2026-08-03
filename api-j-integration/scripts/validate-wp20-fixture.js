const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const filestore = require('../../api-j-desktop/packages/bruno-filestore/dist/cjs/index.js');
const { createCollectionJsonFromPathname } = require('../../api-j-desktop/packages/bruno-cli/src/utils/collection.js');

const collectionPath = path.resolve(__dirname, '../fixtures/api-workspaces/spring-mvc/collection');
const rootContent = fs.readFileSync(path.join(collectionPath, 'opencollection.yml'), 'utf8');
const parsedRoot = filestore.parseCollection(rootContent, { format: 'yml' });
const collection = createCollectionJsonFromPathname(collectionPath);
const requests = flattenRequests(collection.items);

assert.equal(parsedRoot.brunoConfig.opencollection, '1.0.0');
assert.equal(collection.format, 'yml');
assert.equal(requests.length, 6);

for (const item of requests) {
  assert.match(item.request.url, /^\{\{baseUrl\}\}\//);
  assert.ok(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(item.request.method));
}

const environment = filestore.parseEnvironment(
  fs.readFileSync(path.join(collectionPath, 'environments', 'local.yml'), 'utf8'),
  { format: 'yml' }
);
assert.equal(environment.variables.find((variable) => variable.name === 'baseUrl').value, 'http://127.0.0.1:8080');

process.stdout.write(`${JSON.stringify({ format: collection.format, requests: 6, environment: environment.name })}\n`);

function flattenRequests(items) {
  return items.flatMap((item) => item.type === 'folder' ? flattenRequests(item.items || []) : [item]);
}
