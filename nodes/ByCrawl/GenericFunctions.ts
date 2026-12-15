import type {
	DeclarativeRestApiSettings,
	IDataObject,
	IExecutePaginationFunctions,
	INodeExecutionData,
} from 'n8n-workflow';
import { integer, pairedItem } from './OperationChecks';

// Several single-batch operations share the same name as a paginated operation.
const pageParameters = new Map<string, 'cursor' | 'after' | 'page'>([
	['instagram.getUserPosts', 'cursor'],
	['instagram.getPostComments', 'cursor'],
	['x.getUserPosts', 'cursor'],
	['x.searchPosts', 'cursor'],
	['tiktok.getVideoComments', 'cursor'],
	['reddit.getSubredditPosts', 'after'],
	['reddit.getUserPosts', 'after'],
	['reddit.searchPosts', 'after'],
	['trustpilot.getBusinessReviews', 'page'],
	['trustpilot.searchBusinesses', 'page'],
]);

function nextPage(body: unknown, parameter: string, current: unknown): string | undefined {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return;
	const data = body as IDataObject;
	if (data.hasMore === false) return;

	if (parameter === 'page') {
		const pagination = data.pagination as IDataObject | undefined;
		const page = pagination?.currentPage;
		const total = pagination?.totalPages;
		if (typeof page !== 'number' || typeof total !== 'number') return;
		if (!Number.isSafeInteger(page) || !Number.isSafeInteger(total)) return;
		if (page !== Number(current ?? 1) || page < 1 || page >= Math.min(total, 100)) return;
		return String(page + 1);
	}

	const info = data.pageInfo as IDataObject | undefined;
	const cursor = parameter === 'after'
		? data.after
		: data.nextCursor ?? data.cursor ?? (info?.hasNextPage === true ? info.endCursor : undefined);
	return typeof cursor === 'string' && cursor.trim() ? cursor : undefined;
}

export async function byCrawlApiPagination(
	this: IExecutePaginationFunctions,
	requestData: DeclarativeRestApiSettings.ResultOptions,
): Promise<INodeExecutionData[]> {
	const resource = this.getNodeParameter('resource', '');
	const operation = this.getNodeParameter('operation', '');
	const parameter = pageParameters.get(`${resource}.${operation}`);
	const returnAll = this.getNodeParameter('returnAll', false);
	if (typeof returnAll !== 'boolean') throw new Error('Return All must be a boolean.');
	const limit = returnAll ? Infinity : integer('Limit', this.getNodeParameter('limit', 50), Number.MAX_SAFE_INTEGER);
	const signal = this.getExecutionCancelSignal?.();
	const items: INodeExecutionData[] = [];
	const qs = { ...requestData.options.qs };
	const seen = new Set<string>();
	if (parameter && qs[parameter] != null) seen.add(String(qs[parameter]));

	// RoutingNode applies postReceive from the original requestData even when a
	// separate options object is passed to makeRoutingRequest. Capture metadata
	// before rootProperty unwraps the items. Keep the caller's actions intact.
	const original = requestData.postReceive;
	let envelope: unknown;
	if (parameter && original?.length) {
		requestData.postReceive = [
			{
				data: { parameterValue: undefined },
				actions: [async (rows, response) => {
					envelope = response.body;
					return rows;
				}],
			},
			...original,
		];
	}

	try {
		while (items.length < limit) {
			signal?.throwIfAborted();
			envelope = undefined;
			const page = await this.makeRoutingRequest({
				...requestData,
				options: {
					...requestData.options,
					qs: { ...qs },
					abortSignal: requestData.options.abortSignal ?? signal,
				},
			});
			signal?.throwIfAborted();
			for (const item of page) {
				items.push(item.pairedItem ? item : { ...item, ...pairedItem(this, item.json) });
				if (items.length >= limit) return items;
			}
			if (!parameter || !page.length) break;
			// Only an untransformed response can carry metadata on an output item.
			const body = original?.length ? envelope : page.length === 1 ? page[0].json : undefined;
			const next = nextPage(body, parameter, qs[parameter]);
			if (!next || seen.has(next)) break;
			seen.add(next);
			qs[parameter] = next;
		}
		return items;
	} finally {
		requestData.postReceive = original;
	}
}
