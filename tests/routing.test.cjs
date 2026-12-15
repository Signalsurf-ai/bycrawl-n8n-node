const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ByCrawl } = require('../dist/nodes/ByCrawl/ByCrawl.node.js');

const node = new ByCrawl().description;
const first = { id: 'one' };
const second = { id: 'two' };

function routing(resource, operation, pages, { qs = {}, limit, controller = new AbortController() } = {}) {
  const op = node.properties.find(p =>
    p.name === 'operation' && p.displayOptions.show.resource.includes(resource)
  ).options.find(o => o.value === operation);
  assert.equal(op.routing.send.paginate, true);
  const original = [{ data: {}, actions: op.routing.output.postReceive }];
  const request = { options: { qs }, preSend: [], postReceive: original, paginate: true };
  const queries = [];
  const context = {
    getItemIndex: () => 3,
    getNodeParameter: key => ({ resource, operation, returnAll: limit === undefined, limit })[key],
    getExecutionCancelSignal: () => controller.signal,
    async makeRoutingRequest(options) {
      queries.push(options.options.qs);
      assert.equal(options.options.abortSignal, controller.signal);
      assert.ok(pages.length, 'unexpected extra request');
      const body = pages.shift();
      if (body instanceof Error) throw body;
      if (typeof body === 'function') body();
      let items = [{ json: body }];
      // n8n-core 2.13.0 postProcessResponseData uses the original request,
      // including its rootProperty action, before returning to pagination.
      for (const { actions } of request.postReceive) {
        for (const action of actions) {
          if (typeof action === 'function') {
            items = await action.call(this, items, { body });
          } else {
            assert.equal(action.type, 'rootProperty');
            items = items.flatMap(item => item.json[action.properties.property].map(json => ({ json })));
          }
        }
      }
      return items;
    },
  };
  const run = async () => {
    try {
      return await node.requestOperations.pagination.call(context, request);
    } finally {
      assert.equal(request.postReceive, original);
      assert.equal(request.options.qs, qs);
    }
  };
  return { queries, run };
}

test('pagination reads the envelope while preserving real operation outputs and filters', async () => {
  for (const [resource, operation, root, metadata, query] of [
    ['instagram', 'getUserPosts', 'posts', { nextCursor: 'more' }, { cursor: 'more' }],
    ['instagram', 'getPostComments', 'comments', { nextCursor: 'more' }, { cursor: 'more' }],
    ['x', 'getUserPosts', 'tweets', { nextCursor: 'more' }, { cursor: 'more' }],
    ['x', 'searchPosts', 'tweets', { nextCursor: 'more' }, { cursor: 'more' }],
    ['tiktok', 'getVideoComments', 'comments', { cursor: '5', hasMore: true }, { cursor: '5' }],
    ['reddit', 'getSubredditPosts', 'posts', { after: 't3_a' }, { after: 't3_a' }],
    ['reddit', 'getUserPosts', 'posts', { after: 't3_a' }, { after: 't3_a' }],
    ['reddit', 'searchPosts', 'posts', { after: 't3_a' }, { after: 't3_a' }],
    ['trustpilot', 'getBusinessReviews', 'reviews', { pagination: { currentPage: 1, totalPages: 3 } }, { page: '2' }],
    ['trustpilot', 'searchBusinesses', 'businesses', { pagination: { currentPage: 1, totalPages: 3 } }, { page: '2' }],
  ]) {
    const { run, queries } = routing(resource, operation,
      [{ [root]: [first], ...metadata }, { [root]: [second] }], { qs: { q: 'fixture' } });
    assert.deepEqual(await run(), [first, second].map(json => ({ json, pairedItem: { item: 3 } })));
    assert.deepEqual(queries, [{ q: 'fixture' }, { q: 'fixture', ...query }]);
  }
});

test('stop on a limit, terminal marker, empty page, repeated token or provider page cap', async () => {
  const testLimit = routing('instagram', 'getUserPosts', [
    { posts: [first], nextCursor: 'next' }, { posts: [second, first], nextCursor: 'unused' },
  ], { limit: 2 });
  assert.deepEqual(await testLimit.run(), [first, second].map(json => ({ json, pairedItem: { item: 3 } })));
  assert.equal(testLimit.queries.length, 2);
  for (const [resource, operation, body, qs] of [
    ['tiktok', 'getVideoComments', { comments: [first], cursor: 'unused', hasMore: false }],
    ['instagram', 'getUserPosts', { posts: [], nextCursor: 'unused' }],
    ['instagram', 'getUserPosts', { posts: [{ cursor: 'item-only' }] }],
    ['facebook', 'getUserPosts', { posts: [first], nextCursor: 'unsupported' }],
    ['reddit', 'searchPosts', { posts: [first], after: 'repeat' }, { after: 'repeat' }],
    ['trustpilot', 'searchBusinesses', { businesses: [first], pagination: { currentPage: 100, totalPages: 400 } }, { page: 100 }],
    ['trustpilot', 'searchBusinesses', { businesses: [first], pagination: { currentPage: 3, totalPages: 8 } }, { page: 4 }],
  ]) {
    const { run, queries } = routing(resource, operation, [body], { qs });
    await run();
    assert.equal(queries.length, 1);
  }
});

test('a failed second page rejects and always restores the original action list', async () => {
  const { run } = routing('reddit', 'searchPosts',
    [{ posts: [first], after: 'next' }, new Error('provider unavailable')]);
  await assert.rejects(run(), /provider unavailable/);
});

test('cancellation prevents further page requests', async () => {
  for (const before of [true, false]) {
    const controller = new AbortController();
    const page = Object.assign(() => controller.abort(), { posts: [first], nextCursor: 'next' });
    const { run, queries } = routing('instagram', 'getUserPosts', [page], { controller });
    if (before) controller.abort();
    await assert.rejects(run(), { name: 'AbortError' });
    assert.equal(queries.length, before ? 0 : 1);
  }
});
