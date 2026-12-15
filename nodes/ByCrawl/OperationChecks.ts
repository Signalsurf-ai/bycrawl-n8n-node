import type {
  IDataObject,
  IExecuteSingleFunctions,
  IHttpRequestOptions,
  IN8nHttpFullResponse,
  INodeExecutionData,
  PreSendAction,
} from 'n8n-workflow';

export function retired(message: string): PreSendAction {
  return async function stopRetiredOperation() {
    throw new Error(message);
  };
}

export function integer(field: string, input: unknown, max: number): number {
  const n = typeof input === 'string' && /^\d+$/.test(input) ? Number(input) : input;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > max) {
    throw new Error(field + ' must be a whole number from 1 to ' + max + '.');
  }
  return n;
}

function required(input: unknown, field: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new Error(field + ' is required.');
  return input;
}

function segment(request: IHttpRequestOptions, input: unknown, field: string, reserved = false, suffix = ''): void {
  const value = required(input, field);
  // Verify the actual rendered path too. A dynamic expression may resolve differently on a second read.
  const rendered = request.url.split('/').slice(3).join('/');
  if (rendered !== value + suffix
    || /[\s/\\?#%\p{Cc}]/u.test(value) || value === '.' || value === '..'
    || (reserved && value === 'search')) {
    throw new Error('Enter the ' + field + ' alone, without a URL or query parameters.');
  }
}

// n8n dateTime inputs are ISO strings. Reject missing timezones and normalized invalid dates.
function instant(field: string, raw: unknown): { ms: number, micros: string } {
  const value = required(raw, field);
  const parsed = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/.exec(value);
  const time = Date.parse(value);
  if (!parsed || !Number.isFinite(time) || parsed[1] === '0000'
    || new Date(value.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== value.slice(0, 10)) {
    throw new Error(field + ' must be a valid ISO 8601 date and time with a timezone.');
  }
  // The gateway compares datetimes at microsecond precision.
  const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
  return { ms: time, micros: fraction.padEnd(6, '0').slice(3, 6) };
}

// RoutingNode uses one execution context per input. Capture the resolved values
// once so expressions cannot change the output shape or count after the request.
const searches = new WeakMap<IExecuteSingleFunctions, { count: number, full: boolean }>();

function checkSearch(qs: IDataObject): number {
  required(qs.q, 'Query');
  const type = qs.search_type === undefined ? 'top' : qs.search_type;
  if (type !== 'top' && type !== 'recent') throw new Error('Choose Top or Recent for Search Type.');
  const recent = type === 'recent';
  const count = qs.count === undefined ? 10 : integer('Count', qs.count, recent ? 200 : 25);
  if (!recent && (qs.since !== undefined || qs.until !== undefined)) {
    throw new Error('Choose Recent to use Since or Until.');
  }
  const since = qs.since === undefined ? undefined : instant('Since', qs.since);
  const until = qs.until === undefined ? undefined : instant('Until', qs.until);
  if (since && until && (since.ms > until.ms || (since.ms === until.ms && since.micros > until.micros))) {
    throw new Error('Since must be at or before Until.');
  }
  return count;
}

export async function checkThreads(this: IExecuteSingleFunctions, request: IHttpRequestOptions) {
  const qs = request.qs ?? {};
  const op = this.getNodeParameter('operation');
  if (op === 'searchPosts') {
    const full = this.getNodeParameter('includeSearchMetadata', false);
    if (typeof full !== 'boolean') throw new Error('Include Search Metadata must be a boolean.');
    searches.set(this, { count: checkSearch(qs), full });
  }
  if (op === 'searchUsers') {
    required(qs.q, 'Query');
    if (qs.count !== undefined) integer('Count', qs.count, 25);
  }
  if (op === 'getUser' || op === 'getUserPosts') {
    segment(request, this.getNodeParameter('username'), 'Username', op === 'getUser', op === 'getUser' ? '' : '/posts');
  }
  if (op === 'getPost') segment(request, this.getNodeParameter('postId'), 'Post ID', true);
  if (op === 'getManyPosts' && !required(qs.ids, 'Post IDs').split(',').some(v => v.trim())) {
    throw new Error('Enter one or more Post IDs.');
  }
  return request;
}

export async function checkTikTok(this: IExecuteSingleFunctions, request: IHttpRequestOptions) {
  const qs = request.qs ?? {};
  const op = this.getNodeParameter('operation');
  if (op === 'searchVideos') required(qs.q, 'Query');
  else if (op === 'getUserVideos' || op === 'getUser') {
    segment(request, this.getNodeParameter('username'), 'Username', op === 'getUser', op === 'getUser' ? '' : '/videos');
  } else {
    const suffix = op === 'getVideoComments' ? '/comments' : op === 'getVideoSubtitles' ? '/subtitles' : '';
    segment(request, this.getNodeParameter('videoId'), 'Video ID', op === 'getVideo', suffix);
  }
  if (qs.count !== undefined) integer('Count', qs.count, op === 'searchVideos' ? 30 : 50);
  return request;
}

export async function checkPtt(this: IExecuteSingleFunctions, request: IHttpRequestOptions) {
  const qs = request.qs ?? {};
  const op = this.getNodeParameter('operation');
  if (op === 'getPost') required(qs.url, 'Post URL');
  else {
    const suffix = op === 'getBoardPosts' ? '/posts' : op === 'searchPosts' ? '/search' : '';
    segment(request, this.getNodeParameter('boardName'), 'Board Name', false, suffix);
  }
  if (op === 'searchPosts') required(qs.q, 'Query');
  if (qs.count !== undefined) integer('Count', qs.count, 40);
  if (qs.page !== undefined) integer('Page', qs.page, Number.MAX_SAFE_INTEGER);
  return request;
}

function record(value: unknown): value is IDataObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function valid(value: unknown): value is IDataObject {
  return record(value) && !value.error && !value.warning && value.success !== false && value.ok !== false
    && [value.errors, value.warnings].every(v => !v || (Array.isArray(v) && v.length === 0));
}

export async function threadsSearchResults(
  this: IExecuteSingleFunctions,
  _items: INodeExecutionData[],
  response: IN8nHttpFullResponse,
): Promise<INodeExecutionData[]> {
  const request = searches.get(this);
  searches.delete(this);
  if (!request) throw new Error('Missing Threads search request context.');
  const body: unknown = response.body;
  if (!valid(body) || !Array.isArray(body.posts) || body.posts.length > request.count || !body.posts.every(
    item => valid(item) && typeof item.id === 'string' && item.id.trim(),
  )) {
    throw new Error('Invalid Threads search response. Check the post list before retrying.');
  }
  const { search } = body;
  if ((request.full || search !== undefined)
    && (!valid(search) || typeof search.partial !== 'boolean'
      || search.requestedCount !== request.count || search.returnedCount !== body.posts.length)) {
    throw new Error('Missing or inconsistent Threads search metadata. Check the batch before retrying.');
  }
  if (request.full) return [{ json: body }];
  return body.posts.map(post => ({ json: post as IDataObject }));
}

export async function checkMaps(this: IExecuteSingleFunctions, request: IHttpRequestOptions) {
  const search = this.getNodeParameter('operation') === 'searchPlaces';
  required(search ? request.qs?.q : request.qs?.query, search ? 'Query' : 'Place Query');
  return request;
}

export async function placesSearchResults(
  _items: INodeExecutionData[],
  response: IN8nHttpFullResponse,
): Promise<INodeExecutionData[]> {
  const body: unknown = response.body;
  const message = 'Invalid Google Maps search response. Check the places before retrying.';
  if (!valid(body)) throw new Error(message);
  const wrapped = body.data !== undefined;
  if (wrapped && (body.success !== true || 'places' in body || 'place' in body || 'resultType' in body)) {
    throw new Error(message);
  }
  const result = wrapped ? body.data : body;
  if (!valid(result)) throw new Error(message);

  // A specific query can resolve directly to a place instead of a list.
  const one = result.resultType === 'place';
  const list = result.resultType === 'list' || result.resultType === undefined;
  if ((!one && !list) || (one && 'places' in result) || (list && 'place' in result)) {
    throw new Error(message);
  }
  const places = one ? [result.place] : result.places;
  if (!Array.isArray(places)) throw new Error(message);
  return places.map(place => {
    if (!valid(place) || ![place.name, place.placeId, place.address].some(v => typeof v === 'string' && v.trim())) {
      throw new Error(message);
    }
    return { json: place };
  });
}
