const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');
const { generateOpenApiDocument, serializeOpenApiDocument } = require('../out/analyzer/OpenApiDocumentGenerator');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-mvc');
const invalidFixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-invalid');
const expected = require('../../api-j-integration/fixtures/spring-mvc/expected-endpoints.json');

test('analyzes the Spring MVC fixture with all expected operations', async () => {
  const result = await new SpringAnalyzer().analyze(fixtureRoot);
  const actualOperations = result.project.operations
    .map(({ httpMethod, path: operationPath }) => ({ method: httpMethod, path: operationPath }))
    .sort(compareRoute);
  const expectedOperations = [...expected.operations].sort(compareRoute);

  assert.deepEqual(actualOperations, expectedOperations);
  assert.equal(result.stats.scannedFileCount, 8);
  assert.equal(result.stats.controllerCount, 3);
  assert.equal(result.stats.operationCount, 13);
  assert.deepEqual(result.diagnostics, []);
});

test('builds nested, collection, map and required DTO schemas', async () => {
  const { project } = await new SpringAnalyzer().analyze(fixtureRoot);
  const address = project.schemas.Address;
  const envelope = project.schemas.UserEnvelope;

  assert.ok(address);
  assert.deepEqual(address.required, ['city']);
  assert.equal(address.properties.city.type, 'string');
  assert.ok(envelope);
  assert.deepEqual(envelope.required, ['primaryAddress', 'addresses', 'metadata']);
  assert.equal(envelope.properties.primaryAddress.$ref, '#/components/schemas/Address');
  assert.equal(envelope.properties.addresses.type, 'array');
  assert.equal(envelope.properties.addresses.items.$ref, '#/components/schemas/Address');
  assert.equal(envelope.properties.metadata.type, 'object');
  assert.equal(envelope.properties.metadata.additionalProperties.type, 'string');
  assert.deepEqual(project.schemas.CreateUserRequest.required, ['email', 'displayName']);
  assert.equal(project.schemas.CreateUserRequest.properties.email.type, 'string');
  assert.equal(project.schemas.UserResponse.properties.id.type, 'integer');
});

test('a generic wrapper return type keeps the shape its class declares', async () => {
  const { project } = await new SpringAnalyzer().analyze(fixtureRoot);
  const listOrders = project.operations.find((operation) => operation.javaMethod === 'listOrders');
  const ref = listOrders.responses['200'].content['application/json'].schema.$ref;
  const page = project.schemas[ref.replace('#/components/schemas/', '')];

  // PageResponse<T> declares six fields and holds its payload in a List<T>.
  assert.deepEqual(Object.keys(page.properties), ['code', 'message', 'data', 'total', 'page', 'size']);
  assert.equal(page.properties.data.type, 'array');
  assert.equal(page.properties.data.items.$ref, '#/components/schemas/OrderDto');
  assert.deepEqual(page.properties.total, { type: 'integer', format: 'int64' });
  // The type variable is not a class, so nothing may reference a schema named T.
  assert.equal('T' in project.schemas, false);
  assert.deepEqual(project.schemas.PageResponse.properties.data.items, {});
});

test('continues after invalid Java and reports the exact source location', async () => {
  const result = await new SpringAnalyzer().analyze(invalidFixtureRoot);
  const syntaxDiagnostic = result.diagnostics.find((diagnostic) => diagnostic.code === 'SPRING_JAVA_SYNTAX_ERROR');

  assert.ok(result.project.operations.some((operation) => operation.path === '/health'));
  assert.ok(syntaxDiagnostic);
  assert.equal(syntaxDiagnostic.severity, 'error');
  assert.match(syntaxDiagnostic.file, /BrokenController\.java$/);
  assert.equal(typeof syntaxDiagnostic.line, 'number');
  assert.equal(typeof syntaxDiagnostic.character, 'number');
});

test('produces stable source identities and operation IDs', async () => {
  const analyzer = new SpringAnalyzer();
  const first = await analyzer.analyze(fixtureRoot);
  const second = await analyzer.analyze(fixtureRoot);
  const selectIdentity = (result) => result.project.operations.map(({ sourceKey, operationId }) => ({ sourceKey, operationId }));

  assert.deepEqual(selectIdentity(first), selectIdentity(second));
  for (const operation of first.project.operations) {
    assert.match(operation.sourceKey, /^internal\.apij\.fixture\.api\.\w+Controller#\w+\([^)]*\)$/);
    assert.match(operation.operationId, /^(user|order|product)_\w+_[a-f0-9]{12}$/);
  }
});

test('maps PATCH, headers, path variables and request bodies correctly', async () => {
  const { project } = await new SpringAnalyzer().analyze(fixtureRoot);
  const list = project.operations.find((operation) => operation.javaMethod === 'list');
  const rename = project.operations.find((operation) => operation.javaMethod === 'rename');
  const create = project.operations.find((operation) => operation.javaMethod === 'create');

  assert.ok(list);
  // A @RequestParam carrying a defaultValue is optional in Spring, so it is
  // reported as not required and the default is published on the schema.
  assert.deepEqual(
    list.parameters.map(({ name, in: location, required }) => ({ name, location, required })),
    [
      { name: 'page', location: 'query', required: false },
      { name: 'size', location: 'query', required: false },
      { name: 'X-Tenant-Id', location: 'header', required: false },
    ]
  );
  assert.deepEqual(
    list.parameters.map(({ schema }) => schema.default),
    [0, 20, undefined]
  );
  assert.ok(rename);
  assert.equal(rename.httpMethod, 'PATCH');
  assert.equal(rename.path, '/api/users/{id}/display-name');
  assert.ok(rename.requestBody);
  assert.ok(create);
  assert.ok(create.requestBody);
  assert.equal(create.parameters.some((parameter) => parameter.in === 'body'), false);
});

test('returns a structured diagnostic when scanning fails', async () => {
  const failingFileSystem = {
    async findJavaFiles() {
      throw new Error('fixture scan failed');
    },
    async readTextFile() {
      throw new Error('unexpected read');
    },
  };
  const result = await new SpringAnalyzer(failingFileSystem).analyze(fixtureRoot);

  assert.equal(result.stats.scannedFileCount, 0);
  assert.equal(result.diagnostics[0].code, 'SPRING_SCAN_FAILED');
  assert.equal(result.diagnostics[0].severity, 'error');
  assert.match(result.diagnostics[0].message, /fixture scan failed/);
});

test('generates deterministic OpenAPI 3.0.1 outside the VS Code adapter', async () => {
  const { project } = await new SpringAnalyzer().analyze(fixtureRoot);
  const first = serializeOpenApiDocument(project);
  const second = serializeOpenApiDocument(project);
  const document = generateOpenApiDocument(project);
  const patch = document.paths['/api/users/{id}/display-name'].patch;

  assert.equal(first, second);
  assert.equal(document.openapi, '3.0.1');
  assert.equal(patch.operationId, project.operations.find((operation) => operation.httpMethod === 'PATCH').operationId);
  assert.match(patch['x-source-key'], /#rename\(long,String\)$/);
  assert.match(patch['x-source-location'].file, /UserController\.java$/);
  assert.equal('timestamp' in document.info, false);
});

function compareRoute(left, right) {
  return left.path.localeCompare(right.path) || left.method.localeCompare(right.method);
}
