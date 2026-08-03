const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { SpringAnalyzer } = require('../out/analyzer/SpringAnalyzer');

const fixtureRoot = path.resolve(__dirname, '../../api-j-integration/fixtures/spring-generics');

let cached;
async function analyze() {
  cached ??= await new SpringAnalyzer().analyze(fixtureRoot);
  return cached;
}

function responseSchema(project, javaMethod) {
  const operation = project.operations.find((entry) => entry.javaMethod === javaMethod);
  assert.ok(operation, `no operation for ${javaMethod}`);
  const responses = operation.responses;
  const status = Object.keys(responses)[0];
  return responses[status].content['application/json'].schema;
}

function refName(schema) {
  assert.ok(schema.$ref, `expected a $ref, got ${JSON.stringify(schema)}`);
  return schema.$ref.replace('#/components/schemas/', '');
}

function resolved(project, schema) {
  const target = project.schemas[refName(schema)];
  assert.ok(target, `unresolved $ref: ${schema.$ref}`);
  return target;
}

// ─── Generic wrapper resolution ───────────────────────────────────

test('an unknown wrapper keeps every declared sibling field', async () => {
  const { project } = await analyze();
  const page = resolved(project, responseSchema(project, 'listOrders'));

  assert.deepEqual(Object.keys(page.properties).sort(), [
    'code',
    'message',
    'page',
    'rows',
    'size',
    'total',
  ]);
  assert.deepEqual(page.properties.total, { type: 'integer', format: 'int64' });
  assert.deepEqual(page.properties.code, { type: 'integer', format: 'int32' });
  assert.equal(page.properties.message.type, 'string');
});

test('a declared payload field keeps the container it was declared with', async () => {
  const { project } = await analyze();
  const page = resolved(project, responseSchema(project, 'listOrders'));

  // `List<E> rows` is an array of E, not a bare E.
  assert.equal(page.properties.rows.type, 'array');
  assert.equal(refName(page.properties.rows.items), 'OrderDto');
});

test('the declared class wins over the hardcoded wrapper table', async () => {
  const { project } = await analyze();
  const result = resolved(project, responseSchema(project, 'getOrder'));

  // Result<T> is in the hardcoded table as {code,message,msg,data}, but the
  // source declares {success,errorCode,payload}. The source is the truth.
  assert.deepEqual(Object.keys(result.properties).sort(), ['errorCode', 'payload', 'success']);
  assert.equal(result.properties.success.type, 'boolean');
  assert.equal(refName(result.properties.payload), 'OrderDto');
  assert.equal('data' in result.properties, false);
  assert.equal('code' in result.properties, false);
});

test('type variables never leak into $ref targets', async () => {
  const { project } = await analyze();
  const dangling = [];
  const walk = (node, trail) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string') {
      const name = node.$ref.replace('#/components/schemas/', '');
      if (!project.schemas[name]) dangling.push(`${trail} -> ${name}`);
    }
    for (const [key, value] of Object.entries(node)) walk(value, `${trail}.${key}`);
  };
  for (const [name, schema] of Object.entries(project.schemas)) walk(schema, name);

  // `T`, `E` and `P` are type variables. A schema named after one cannot exist.
  assert.equal('T' in project.schemas, false);
  assert.equal('E' in project.schemas, false);
  assert.equal('P' in project.schemas, false);
  // The only unresolvable target is the type that genuinely is not in the source.
  assert.deepEqual(
    [...new Set(dangling.map((entry) => entry.split(' -> ')[1]))],
    ['ExternalReportDto']
  );
});

test('an unparameterised generic class exposes its type variables as unconstrained', async () => {
  const { project } = await analyze();
  const raw = project.schemas.PageResult;

  assert.ok(raw, 'the raw generic class should still be published');
  assert.equal(raw.properties.rows.type, 'array');
  assert.deepEqual(raw.properties.rows.items, {});
});

test('nested generics specialise all the way down', async () => {
  const { project } = await analyze();
  const outer = resolved(project, responseSchema(project, 'paged'));
  const inner = resolved(project, outer.properties.payload);

  assert.deepEqual(Object.keys(outer.properties).sort(), ['errorCode', 'payload', 'success']);
  assert.equal(inner.properties.rows.type, 'array');
  assert.equal(refName(inner.properties.rows.items), 'OrderDto');
});

test('a collection or map type argument substitutes into the payload', async () => {
  const { project } = await analyze();
  const list = resolved(project, responseSchema(project, 'all'));
  const map = resolved(project, responseSchema(project, 'index'));

  assert.equal(list.properties.payload.type, 'array');
  assert.equal(refName(list.properties.payload.items), 'OrderDto');
  assert.equal(map.properties.payload.type, 'object');
  assert.equal(refName(map.properties.payload.additionalProperties), 'OrderDto');
});

test('a scalar type argument substitutes without inventing a $ref', async () => {
  const { project } = await analyze();
  const result = resolved(project, responseSchema(project, 'create'));

  assert.deepEqual(result.properties.payload, { type: 'string' });
});

test('parameterised fields on a non-generic DTO are specialised too', async () => {
  const { project } = await analyze();
  const dashboard = resolved(project, responseSchema(project, 'dashboard'));
  const orders = resolved(project, dashboard.properties.orders);
  const status = resolved(project, dashboard.properties.status);

  assert.equal(orders.properties.rows.type, 'array');
  assert.equal(refName(orders.properties.rows.items), 'OrderDto');
  assert.deepEqual(status.properties.payload, { type: 'string' });
});

test('a generic request body specialises and forwards its type variable', async () => {
  const { project } = await analyze();
  const create = project.operations.find((entry) => entry.javaMethod === 'create');
  const envelope = resolved(project, create.requestBody.content['application/json'].schema);

  assert.equal(refName(envelope.properties.body), 'OrderDto');
  // `Result<P>` inside `Envelope<P>` must be carried through to `Result<OrderDto>`.
  const nested = resolved(project, envelope.properties.nested);
  assert.equal(refName(nested.properties.payload), 'OrderDto');
});

test('the same parameterisation reached two ways resolves to one schema', async () => {
  const { project } = await analyze();
  const create = project.operations.find((entry) => entry.javaMethod === 'create');
  const envelope = resolved(project, create.requestBody.content['application/json'].schema);

  // `Result<OrderDto>` is reached once as a return type and once as a nested
  // field. Both must land on the same definition rather than forking.
  assert.equal(refName(responseSchema(project, 'getOrder')), refName(envelope.properties.nested));
});

// ─── Jackson wire names and shapes ────────────────────────────────

test('@JsonProperty renames a property and @JsonIgnore removes it', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.equal('order_no' in order.properties, true);
  assert.equal('orderId' in order.properties, false);
  assert.equal('internalToken' in order.properties, false);
  assert.equal('internal_token' in order.properties, false);
});

test('a class naming strategy renames every unannotated property', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.equal('customer_name' in order.properties, true);
  assert.equal('customerName' in order.properties, false);
  assert.equal('total_amount' in order.properties, true);
  assert.equal('created_at' in order.properties, true);
});

test('@JsonProperty(required = true) marks the wire name required', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.deepEqual(order.required, ['total_amount']);
});

test('@JsonFormat narrows the serialised shape', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.deepEqual(order.properties.created_at, {
    type: 'string',
    format: 'date-time',
    description: 'A pattern narrows the string format.',
  });
  // Shape.STRING wins over the Java type: a Long goes out as a string.
  assert.equal(order.properties.version.type, 'string');
  assert.equal(order.properties.version.format, undefined);
});

test('@JsonIgnore on an accessor hides the backing field', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.equal('password' in order.properties, false);
  assert.equal('secret_hint' in order.properties, false);
});

test('a DTO without a naming strategy keeps its camelCase names', async () => {
  const { project } = await analyze();
  const account = project.schemas.AccountDto;

  assert.deepEqual(Object.keys(account.properties).sort(), [
    'accountName',
    'active',
    'balance_cents',
  ]);
});

// ─── Getter-derived properties ────────────────────────────────────

test('a getter with no backing field becomes a property, Javadoc included', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.deepEqual(order.properties.display_label, {
    type: 'string',
    description: 'Derived: there is no backing field for this one.',
  });
});

test('an is-getter becomes a boolean property', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.deepEqual(order.properties.vip, {
    type: 'boolean',
    description: 'An is-getter contributes a boolean property.',
  });
});

test('a getter backed by a field does not duplicate it', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;
  const names = Object.keys(order.properties);

  assert.equal(names.filter((name) => name === 'customer_name').length, 1);
  assert.equal(names.filter((name) => name === 'order_no').length, 1);
});

test('accessors that are not getters are ignored', async () => {
  const { project } = await analyze();
  const order = project.schemas.OrderDto;

  assert.equal('formatted' in order.properties, false);
  assert.equal('nothing' in order.properties, false);
  assert.equal('serialVersionUID' in order.properties, false);
  assert.equal('scratch' in order.properties, false);
});

test('the full OrderDto wire contract is exactly this', async () => {
  const { project } = await analyze();

  assert.deepEqual(Object.keys(project.schemas.OrderDto.properties).sort(), [
    'created_at',
    'customer_name',
    'display_label',
    'order_no',
    'total_amount',
    'version',
    'vip',
  ]);
});

// ─── Unresolved dependency types ──────────────────────────────────

test('an unresolvable payload type is reported once, not silently dropped', async () => {
  const result = await analyze();
  const unresolved = result.diagnostics.filter(
    (entry) => entry.code === 'SPRING_UNRESOLVED_TYPE_REF'
  );

  assert.deepEqual(
    unresolved.map((entry) => entry.severity),
    ['warning', 'warning']
  );
  assert.equal(result.diagnostics.filter((entry) => entry.severity === 'error').length, 0);

  // The two causes need different fixes, so they must not read the same.
  const missing = unresolved.find((entry) => entry.message.includes('ExternalReportDto'));
  const bodyless = unresolved.find((entry) => entry.message.includes('OrderView'));
  assert.ok(missing, 'a type absent from the scan must be reported');
  assert.match(missing.message, /declared in a dependency/);
  assert.ok(bodyless, 'a type that resolves but yields no schema must be reported');
  assert.match(bodyless.message, /without a readable body/);
});

test('a payload that resolves to an interface is reported, not passed over', async () => {
  const { project } = await analyze();
  const view = responseSchema(project, 'view');

  // Resolving the name is not the same as producing a schema. Landing between
  // those two checks used to leave the reference dangling in silence.
  assert.equal(refName(view), 'OrderView');
  assert.equal('OrderView' in project.schemas, false);
});

// ─── Parameterised superclasses ───────────────────────────────────

test('a concrete subclass inherits its superclass payload type resolved', async () => {
  const { project } = await analyze();
  const page = resolved(project, responseSchema(project, 'orderPage'));

  // `OrderPage extends PageBase<OrderDto>` names OrderDto only in the extends
  // clause, so inheriting the raw parent would drop it.
  assert.deepEqual(Object.keys(page.properties).sort(), ['generatedAt', 'rows', 'total']);
  assert.equal(page.properties.rows.type, 'array');
  assert.equal(refName(page.properties.rows.items), 'OrderDto');
  assert.deepEqual(page.properties.total, { type: 'integer', format: 'int64' });
});

test('a generic subclass forwards its own type variable through extends', async () => {
  const { project } = await analyze();
  const page = resolved(project, responseSchema(project, 'cursorPage'));

  // `CursorPage<R> extends PageBase<R>` specialised as `CursorPage<OrderDto>`
  // has to carry R across the extends clause.
  assert.deepEqual(Object.keys(page.properties).sort(), ['cursor', 'rows', 'total']);
  assert.equal(refName(page.properties.rows.items), 'OrderDto');
});

test('the raw superclass still reports its type variable as unconstrained', async () => {
  const { project } = await analyze();

  // Specialising for a subclass must not overwrite the unparameterised schema.
  assert.deepEqual(project.schemas.PageBase.properties.rows.items, {});
  assert.deepEqual(project.schemas.CursorPage.properties.rows.items, {});
});

// ─── Determinism ──────────────────────────────────────────────────

test('specialised schemas are byte-identical across runs', async () => {
  const first = await new SpringAnalyzer().analyze(fixtureRoot);
  const second = await new SpringAnalyzer().analyze(fixtureRoot);

  assert.equal(JSON.stringify(first.project.schemas), JSON.stringify(second.project.schemas));
  assert.deepEqual(first.diagnostics, second.diagnostics);
});
