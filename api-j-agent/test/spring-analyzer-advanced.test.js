const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-advanced');
const expected = require('../../api-j-integration/fixtures/spring-advanced/expected-endpoints.json');

let cached;
async function analyze() {
  cached ??= await new SpringAnalyzer().analyze(fixtureRoot);
  return cached;
}

function operation(project, predicate) {
  const found = project.operations.find(predicate);
  assert.ok(found, 'expected operation was not produced');
  return found;
}

function route(project, method, apiPath) {
  return operation(project, (item) => item.httpMethod === method && item.path === apiPath);
}

test('discovers every advanced route exactly once', async () => {
  const result = await analyze();
  const actual = result.project.operations
    .map(({ httpMethod, path: operationPath }) => ({ method: httpMethod, path: operationPath }))
    .sort(compareRoute);

  assert.deepEqual(actual, [...expected.operations].sort(compareRoute));
  assert.equal(result.stats.scannedFileCount, 10);
  assert.equal(result.stats.controllerCount, 6);
  assert.equal(result.stats.operationCount, 15);
  assert.equal(result.diagnostics.filter((entry) => entry.severity === 'error').length, 0);
});

test('an inner class declared before the handlers does not drop them', async () => {
  const { project } = await analyze();
  const inner = route(project, 'GET', '/api/advanced/nested/after-inner-class');

  assert.equal(inner.summary, '内部类之后声明的接口');
  assert.equal(
    inner.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/SharedDto'
  );
});

test('keeps same-named inner DTOs apart and reports the collision', async () => {
  const result = await analyze();
  const { project } = result;
  const shared = route(project, 'GET', '/api/advanced/other/shared');
  const collision = result.diagnostics.find((entry) => entry.code === 'SPRING_SCHEMA_NAME_COLLISION');

  assert.equal(
    shared.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/OtherNestedController.SharedDto'
  );
  assert.deepEqual(Object.keys(project.schemas.SharedDto.properties), ['nestedFirstField']);
  assert.deepEqual(
    Object.keys(project.schemas['OtherNestedController.SharedDto'].properties),
    ['otherField']
  );
  assert.ok(collision);
  assert.equal(collision.severity, 'warning');
});

test('expands a multi-path mapping into distinct, individually addressable routes', async () => {
  const { project } = await analyze();
  const first = route(project, 'GET', '/api/advanced/users');
  const second = route(project, 'GET', '/api/advanced/v2/users');

  assert.notEqual(first.sourceKey, second.sourceKey);
  assert.notEqual(first.operationId, second.operationId);
  assert.match(first.sourceKey, /@GET:\/api\/advanced\/users$/);
  assert.match(second.sourceKey, /@GET:\/api\/advanced\/v2\/users$/);
  assert.equal(first.summary, '查询用户（同一方法暴露两个路径）');
});

test('expands a multi-method @RequestMapping and keeps a single-route key stable', async () => {
  const { project } = await analyze();
  const put = route(project, 'PUT', '/api/advanced/toggle');
  const patch = route(project, 'PATCH', '/api/advanced/toggle');
  const single = route(project, 'DELETE', '/api/advanced/reports/{id}');

  assert.notEqual(put.sourceKey, patch.sourceKey);
  // A method that produces one route keeps the plain identity, so existing sync
  // state is not invalidated.
  assert.equal(single.sourceKey, 'internal.apij.advanced.MultiRouteController#deleteReport(String)');
});

test('reads parameter binding defaults, locations and schemas', async () => {
  const { project } = await analyze();
  const list = route(project, 'GET', '/api/advanced/users');
  const byName = Object.fromEntries(list.parameters.map((entry) => [entry.name, entry]));

  assert.equal(byName.page.required, false);
  assert.equal(byName.page.schema.default, 0);
  assert.equal(byName.page.schema.format, 'int32');

  assert.deepEqual(byName.ids.schema, { type: 'array', items: { type: 'integer', format: 'int64' } });
  assert.deepEqual(byName.status.schema.enum, ['DRAFT', 'PUBLISHED', 'ARCHIVED']);

  assert.equal(byName.session.in, 'cookie');
  assert.equal(byName.session.required, true);

  assert.deepEqual(byName.from.schema, { type: 'string', format: 'date' });
  assert.equal(byName.keyword.required, false);
});

test('honours @ResponseStatus and declared media types', async () => {
  const { project } = await analyze();
  const created = route(project, 'POST', '/api/advanced/reports');
  const deleted = route(project, 'DELETE', '/api/advanced/reports/{id}');

  assert.deepEqual(Object.keys(created.responses), ['201']);
  assert.equal(created.responses['201'].description, 'Created');
  assert.ok(created.responses['201'].content['application/xml']);
  assert.equal(created.requestBody.required, true);
  assert.ok(created.requestBody.content['application/xml']);

  assert.deepEqual(Object.keys(deleted.responses), ['204']);
  assert.equal(deleted.responses['204'].content, undefined);
});

test('maps file parameters to a multipart body and marks bodies required', async () => {
  const { project } = await analyze();
  const upload = route(project, 'POST', '/api/advanced/files');
  const avatar = route(project, 'POST', '/api/advanced/files/avatar');
  const optional = route(project, 'POST', '/api/advanced/files/optional-body');
  const uploadSchema = upload.requestBody.content['multipart/form-data'].schema;

  assert.deepEqual(uploadSchema.properties.file, { type: 'string', format: 'binary' });
  assert.equal(uploadSchema.properties.meta.$ref, '#/components/schemas/ReportDto');
  assert.deepEqual(uploadSchema.required, ['file', 'meta']);
  assert.equal(upload.parameters.length, 0);

  assert.deepEqual(
    avatar.requestBody.content['multipart/form-data'].schema.properties.avatar,
    { type: 'string', format: 'binary' }
  );

  assert.equal(optional.requestBody.required, false);
  assert.ok(optional.requestBody.content['application/json']);
});

test('inherits mappings, paths and parameter bindings from an interface', async () => {
  const { project } = await analyze();
  const get = route(project, 'GET', '/api/advanced/orders/{id}');
  const create = route(project, 'POST', '/api/advanced/orders');

  assert.equal(get.controllerClass, 'internal.apij.advanced.OrderApiController');
  assert.deepEqual(
    get.parameters.map(({ name, in: location, required }) => ({ name, location, required })),
    [{ name: 'id', location: 'path', required: true }]
  );
  assert.equal(get.summary, '按 ID 查询订单');
  assert.ok(create.requestBody);
  assert.equal(create.requestBody.content['application/json'].schema.$ref, '#/components/schemas/ReportDto');
});

test('inherits a base path and an unoverridden handler from a superclass', async () => {
  const { project } = await analyze();
  const ping = route(project, 'GET', '/api/advanced/audit/ping');
  const entries = route(project, 'GET', '/api/advanced/audit/entries');

  assert.equal(ping.controllerClass, 'internal.apij.advanced.AuditController');
  assert.equal(ping.summary, '健康检查');
  assert.equal(entries.controllerClass, 'internal.apij.advanced.AuditController');
  // The abstract base class is a web handler, not a payload type.
  assert.equal('BaseAuditController' in project.schemas, false);
});

test('derives formats from Java types and skips static or transient fields', async () => {
  const { project } = await analyze();
  const report = project.schemas.ReportDto;

  assert.deepEqual(report.properties.reportId, { type: 'string', format: 'uuid' });
  assert.deepEqual(report.properties.reportDate, { type: 'string', format: 'date' });
  assert.deepEqual(report.properties.createdAt, { type: 'string', format: 'date-time' });
  assert.deepEqual(report.properties.payload, { type: 'string', format: 'byte' });
  assert.deepEqual(report.properties.status.enum, ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
  assert.deepEqual(report.required, ['title']);
  assert.equal('serialVersionUID' in report.properties, false);
  assert.equal('scratch' in report.properties, false);
  // A field without its own comment must not inherit the class Javadoc.
  assert.equal(report.properties.title.description, undefined);
});

function compareRoute(left, right) {
  return left.path.localeCompare(right.path) || left.method.localeCompare(right.method);
}
