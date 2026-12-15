const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NodeHelpers } = require('n8n-workflow');
const { ByCrawl } = require('../dist/nodes/ByCrawl/ByCrawl.node.js');
const node = new ByCrawl().description;
const ops = (name) => node.properties.find(p => p.name === 'operation' && p.displayOptions.show.resource.includes(name)).options;
const active = (resource, operation, params = {}) =>
  NodeHelpers.getNodeParameters(node.properties, { resource, operation, ...params }, true, false, { typeVersion: 1 }, node);
const context = (args) => ({
  getItemIndex: () => args.itemIndex ?? 0,
  getNode: () => ({ name: 'ByCrawl', type: 'test', typeVersion: 1, parameters: args }),
  getNodeParameter: (k, fallback) => args[k] ?? fallback,
});

async function prepare(resource, operation, qs, params = {}) {
  const { routing } = ops(resource).find(i => i.value === operation);
  const ctx = context({ resource, operation, ...params });
  const url = routing.request?.url.replace(/^=/, '').replace(/\{\{\$parameter\["(\w+)"\]\}\}/g, (_, k) => params[k] ?? '');
  let request = { ...routing.request, qs, url };
  assert.ok(routing.send?.preSend?.length, resource + ' ' + operation);
  for (const f of routing.send.preSend) request = await f.call(ctx, request);
  return request;
}

async function search(body, params = {}) {
  const actions = ops('threads').find(i => i.value === 'searchPosts').routing.output.postReceive;
  const ctx = context({ resource: 'threads', operation: 'searchPosts', ...params });
  const route = ops('threads').find(i => i.value === 'searchPosts').routing;
  const qs = { q: 'valid', ...params.searchOptions };
  for (const check of route.send.preSend) await check.call(ctx, { qs });
  let items = [{ json: body }];
  for (const action of actions) {
    assert.equal(typeof action, 'function');
    items = await action.call(ctx, items, { body, statusCode: 200, headers: {} });
  }
  return items;
}

test('retired operations retain their identifiers and fail before a request can be made', async () => {
  for (const [resource, id, tip] of [
    ['threads', 'getUserReplies', /post ID/i],
    ['threads', 'getPublicFeed', /Search Posts/],
    ['tiktok', 'getCategories', /Search Videos/],
  ]) {
    const option = ops(resource).find(i => i.value === id);
    assert.match(option.name, /retired/i);
    assert.equal(option.routing.request, undefined);
    assert.equal(option.routing.send.paginate, undefined);
    assert.equal(active(resource, id).operation, id);
    await assert.rejects(prepare(resource, id, {}), tip);
  }
});

test('n8n only offers output caps on the operations that consume them', () => {
  let count = 0;
  for (const { value: resource } of node.properties.find(f => f.name === 'resource').options) {
    for (const { value: operation, routing } of ops(resource)) {
      const defaults = active(resource, operation);
      const label = resource + '.' + operation;
      assert.equal(defaults.operation, operation, label);
      assert.equal('returnAll' in defaults, !!routing.send?.paginate, label);
      assert.equal('limit' in defaults, !!routing.send?.paginate, label);
      if (routing.send?.paginate) {
        assert.equal(defaults.limit, 50);
        assert.equal(defaults.returnAll, false);
        assert.equal('limit' in active(resource, operation, { returnAll: true }), false);
      }
      count++;
    }
  }
  assert.equal(count, 66);
});

test('one result per post is still the default, full mode keeps the unmodified batch', async () => {
  assert.equal(active('threads', 'searchPosts').includeSearchMetadata, false);
  for (const posts of [[], [{ id: 'example', stats: { likes: null }, dedupKey: null }]]) {
    for (const partial of [false, true]) {
      const body = { posts, search: { requestedCount: 10, returnedCount: posts.length, partial,
        reason: partial ? 'incomplete_results' : null } };
      assert.deepEqual(await search(body), posts.map(json => ({ json, pairedItem: { item: 0 } })));
      const result = await search(body, { includeSearchMetadata: true });
      assert.deepEqual(result, [{ json: body, pairedItem: { item: 0 } }]);
    }
  }
  assert.deepEqual(await search({ posts: [] }), []);
  assert.equal(active('threads', 'getPost', { additionalFields: { mode: 'full' } }).additionalFields, undefined);
  assert.equal(active('threads', 'getManyPosts').additionalFields, undefined);
});

test('missing or contradictory search output fails without substituting an empty batch', async () => {
  const valid = { requestedCount: 10, returnedCount: 0, partial: false };
  for (const body of [
    null, {}, { posts: null }, { posts: [] }, { posts: [], search: null },
    { posts: [{ error: 'failed' }], search: { ...valid, returnedCount: 1 } },
    { posts: [null], search: { ...valid, returnedCount: 1 } },
    { posts: [{}], search: { ...valid, returnedCount: 1 } },
    { posts: [], search: { ...valid, partial: 'false' } },
    { posts: [], search: { ...valid, requestedCount: 9 } },
    { posts: [], search: { ...valid, returnedCount: 1 } },
    { posts: [], search: valid, ok: false },
    { posts: [], search: valid, statusCode: 502 },
    { posts: [], search: valid, statusCode: 200, status_code: 503 },
    { posts: [], search: valid, status_code: '429' },
    { posts: [], search: valid, ok: 'false' },
    { posts: [], search: valid, success: 0 },
    { posts: [], search: { ...valid, reason: 'incomplete_results' } },
    { posts: [], search: { ...valid, partial: true, reason: null } },
    { posts: [], search: valid, errors: ['unavailable'] },
    { posts: [], search: valid, warnings: ['unavailable'] },
    { posts: [], search: { ...valid, success: false } },
    { posts: [{ id: 'row', ok: false }], search: { ...valid, returnedCount: 1 } },
    { posts: [{ id: 'row', errors: ['failed'] }], search: { ...valid, returnedCount: 1 } },
    { posts: [{ id: ' ' }], search: { ...valid, returnedCount: 1 } },
    { posts: [], search: valid, error: 'private-fixture' },
  ]) {
    await assert.rejects(search(body, { includeSearchMetadata: true }), error =>
      /Threads/.test(error.message) && !error.message.includes('private-fixture'));
  }
  await assert.rejects(search({}), /Threads/);
  await assert.rejects(search({ posts: [{ id: 'row' }, { id: 'two' }] }, { searchOptions: { count: 1 } }), /Threads/);
  await assert.rejects(search({ posts: [], ok: false }), /Threads/);
  assert.deepEqual(await search({ posts: [], errors: [], warnings: [] }), []);
});

test('block unsafe counts, missing fields and incompatible date filters before calling the Gateway', async () => {
  for (const [res, op, max, params] of [
    ['threads', 'searchPosts', 25, {}], ['threads', 'searchUsers', 25, {}],
    ['ptt', 'getBoardPosts', 40, { boardName: 'Stock' }],
    ['ptt', 'searchPosts', 40, { boardName: 'Stock' }],
    ['tiktok', 'searchVideos', 30, {}], ['tiktok', 'getUserVideos', 50, { username: 'demo' }],
  ]) {
    for (const count of [1, max]) {
      const qs = { count, q: 'valid' };
      assert.deepEqual((await prepare(res, op, qs, params)).qs, qs);
    }
    for (const count of [0, 1.5, max + 1, -1, 'no', true]) {
      await assert.rejects(prepare(res, op, { q: 'valid', count }, params), /Count/);
    }
  }

  const since = '2026-12-15T08:00:00+08:00', until = '2026-12-15T00:00:00Z';
  const recent = { q: '台北', search_type: 'recent', count: 200, since, until };
  assert.deepEqual((await prepare('threads', 'searchPosts', recent)).qs, recent);
  for (const qs of [{}, { q: ' ' }, { q: 'abc', search_type: 'wrong' }, { ...recent, count: 201 },
    { ...recent, search_type: 'top' }, { q: 'abc', until }, { ...recent, until: '2026-12-14T23:59:59Z' },
    { ...recent, since: '2026-12-15T00:00:00.000001Z' }, { ...recent, since: 'nope' }, { ...recent, until: '2026-12-15T08:00:00' },
    { ...recent, since: '2026-02-30T12:30:00+08:00' }]) {
    await assert.rejects(prepare('threads', 'searchPosts', qs), /Count|Query|Recent|Search Type|Since|Until/);
  }
  await assert.rejects(prepare('ptt', 'searchPosts', { q: 'tea' }, { boardName: '../bad' }), /Board Name/);
  await assert.rejects(prepare('ptt', 'getBoardPosts', { page: 1.5 }, { boardName: 'Stock' }), /Page/);
  await assert.rejects(prepare('tiktok', 'searchVideos', { q: '   ' }), /Query/);
  await assert.rejects(prepare('threads', 'getManyPosts', { ids: ' , ' }), /Post IDs/);
  await assert.rejects(prepare('threads', 'getUser', {}, { username: '' }), /Username/);
  const get = ops('threads').find(i => i.value === 'getPost').routing.send.preSend[0];
  await assert.rejects(get.call(context({ operation: 'getPost', postId: 'abc' }),
    { url: '/threads/posts/different' }), /Post ID/);
});

test('Threads uses the actual request count and output choice once per input', async () => {
  const route = ops('threads').find(i => i.value === 'searchPosts').routing;
  const requests = await Promise.all([1, 25, 200].map(async count => {
    const args = { operation: 'searchPosts', includeSearchMetadata: count !== 25 };
    const ctx = context(args);
    await route.send.preSend[0].call(ctx, { qs: { q: 'valid', search_type: 'recent', count: String(count) } });
    args.includeSearchMetadata = !args.includeSearchMetadata;
    const body = { posts: [], search: { requestedCount: count, returnedCount: 0, partial: false } };
    return async () => assert.deepEqual(await route.output.postReceive[0].call(ctx, [], { body }),
      count === 25 ? [] : [{ json: body, pairedItem: { item: 0 } }]);
  }));
  for (const check of requests.reverse()) await check();
  for (const value of ['false', 1, 'yes']) {
    await assert.rejects(prepare('threads', 'searchPosts', { q: 'ok' }, { includeSearchMetadata: value }), /Metadata/);
  }
});

test('bad pagination settings fail before the first request, even with expressions', async () => {
  for (const params of [
    { returnAll: 'false' }, { returnAll: 1 }, { limit: 0 }, { limit: NaN }, { limit: 'a' },
    { limit: 1.5 }, { limit: true }, { limit: Infinity }, { limit: -1 },
  ]) {
    let calls = 0;
    const ctx = { ...context({ resource: 'x', operation: 'getUserPosts', ...params }),
      makeRoutingRequest: async () => { calls++; return []; } };
    await assert.rejects(node.requestOperations.pagination.call(ctx, { options: {} }), /Limit|Return All/);
    assert.equal(calls, 0);
  }
});

test('Google Maps search handles a list, a single match and an empty batch', async () => {
  const route = ops('gmaps').find(i => i.value === 'searchPlaces').routing;
  const run = body => route.output.postReceive[0].call(context({}), [{ json: body }], { body });
  const place = { name: 'Sample Cafe', rating: null, address: 'Taipei' };
  const list = { resultType: 'list', places: [place], totalResults: 1 };
  const single = { resultType: 'place', place };
  for (const payload of [single, list, { places: [place] }]) {
    for (const body of [payload, { success: true, queued: true, data: payload }]) {
      assert.deepEqual(await run(body), [{ json: place, pairedItem: { item: 0 } }]);
    }
  }
  assert.deepEqual(await run({ resultType: 'list', places: [], totalResults: 0 }), []);
  for (const body of [
    null, {}, { resultType: 'place' }, { resultType: 'other', places: [] },
    { places: [null] }, { places: [{}] }, { ...list, place }, { ...single, places: [] },
    { ...single, place: { name: 'x', error: 'invalid' } }, { ...list, warnings: ['invalid'] },
    { ...list, status_code: 503 }, { ...single, statusCode: 500, status_code: 200 },
    { ...list, ok: 'false' }, { ...single, success: 0 }, { ...single, statusCode: 500 },
    { success: false, data: single }, { success: true, data: { ...list, error: 'failed' } },
    { success: true, queued: true }, { ...list, data: single },
  ]) await assert.rejects(run(body), /Google Maps/);
  await assert.rejects(prepare('gmaps', 'searchPlaces', { q: '  ' }), /Query/);
  await assert.rejects(prepare('gmaps', 'getPlace', { query: '' }), /Query/);
});

test('an unresolved configured filter cannot silently request the default batch', async () => {
  for (const [res, op, key, params] of [
    ['threads', 'searchPosts', 'search_type', {}],
    ['threads', 'searchPosts', 'since', {}],
    ['threads', 'searchPosts', 'until', {}],
    ['threads', 'searchPosts', 'count', {}],
    ['threads', 'searchUsers', 'count', {}],
    ['tiktok', 'searchVideos', 'count', {}],
    ['tiktok', 'getUserVideos', 'count', { username: 'demo' }],
    ['ptt', 'getBoardPosts', 'page', { boardName: 'Stock' }],
    ['ptt', 'getBoardPosts', 'count', { boardName: 'Stock' }],
    ['ptt', 'searchPosts', 'count', { boardName: 'Stock' }],
    ['gmaps', 'searchPlaces', 'language', {}],
    ['tiktok', 'getVideoSubtitles', 'language', { videoId: '123' }],
  ]) {
    const qs = op === 'searchPosts' && res === 'threads' ? { q: 'tea', search_type: 'recent' } : { q: 'tea' };
    assert.deepEqual((await prepare(res, op, qs, params)).qs, qs);
    for (const value of [undefined, null, '']) {
      await assert.rejects(prepare(res, op, { ...qs, [key]: value }, params), /Count|Page|Type|Since|Until|Language/);
    }
  }
});

test('links each result to its own input when an earlier search returns nothing', async () => {
  const maps = ops('gmaps').find(i => i.value === 'searchPlaces').routing.output.postReceive[0];
  for (const n of [0, 1, 2]) {
    const posts = Array.from({ length: n }, (_, i) => ({ id: String(i) }));
    const places = Array.from({ length: n }, (_, i) => ({ name: String(i) }));
    const body = { posts, search: { partial: false, returnedCount: n, requestedCount: 10 } };
    const itemIndex = n === 0 ? 0 : 1;
    const pairedItem = { item: itemIndex };
    const expectPaired = json => ({ json, pairedItem });
    assert.deepEqual(await search(body, { itemIndex }), posts.map(expectPaired));
    assert.deepEqual(await search(body, { itemIndex, includeSearchMetadata: true }), [expectPaired(body)]);
    assert.deepEqual(await maps.call(context({ itemIndex }), [], { body: { places } }), places.map(expectPaired));
  }
});

test('keeps the input index on unpaginated user, post and suggestion lists', async () => {
  const rows = [{ id: 'one' }, { id: 'two' }];
  for (const [res, operation, root] of [
    ['threads', 'getUserPosts', 'posts'], ['threads', 'searchUsers', 'users'],
    ['threads', 'getManyPosts'], ['trustpilot', 'getSuggestions'],
  ]) {
    const ctx = context({ itemIndex: 5, operation });
    const output = ops(res).find(o => o.value === operation).routing.output.postReceive[0];
    const run = body => output.call(ctx, [], { body });
    assert.deepEqual(await run(root ? { [root]: rows } : rows),
      rows.map(json => ({ json, pairedItem: { item: 5 } })));
    assert.deepEqual(await run(root ? { [root]: [] } : []), []);
    await assert.rejects(run(undefined), /list/);
    await assert.rejects(run(root ? { [root]: [null] } : [null]), /list/);
  }
});

test('gives actionable guidance for DateTime objects and numeric IDs', async () => {
  const qs = { q: 'tea', since: { isLuxonDateTime: true }, search_type: 'recent' };
  await assert.rejects(prepare('threads', 'searchPosts', qs), /toISO/);
  await assert.rejects(prepare('threads', 'getPost', {}, { postId: 123 }), /strings/);
});
