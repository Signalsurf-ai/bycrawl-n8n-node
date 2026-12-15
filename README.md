# ByCrawl for n8n

Use a ByCrawl API key to look up public posts, profiles, businesses and jobs in n8n workflows.

## Installation and versions

These instructions describe the source tree at version `0.2.0`. On December 15,
2026, the latest package on npm was `0.1.0`. Check your installed version and
its release notes before relying on the controls or safeguards below. Merging
source changes does not update an installed node.

- **Self-hosted n8n**. If your administrator allows community packages, go to
  **Settings > Community Nodes** and install [`@bycrawl/n8n-nodes-bycrawl`](https://www.npmjs.com/package/@bycrawl/n8n-nodes-bycrawl).
- **n8n Cloud**. The node picker only offers verified community nodes that your
  workspace allows. If ByCrawl is unavailable, use **HTTP Request** with a
  stored Header Auth credential for `x-api-key`. A Threads search uses
  `GET https://api.bycrawl.com/threads/posts/search` with `q` as a query
  parameter. This returns the whole batch and costs credits on success.

## Credentials

Create a key with the required scopes in [ByCrawl](https://www.bycrawl.com).
In n8n, open **Credentials**, add a **ByCrawl API** credential and save the key
there. Keep the value out of URLs, node parameters, workflow exports and logs.
The source version tests the key with `GET /account` (0 credits). This check is
rate limited and cannot verify that every operation is in scope. Older versions
may test a billable Threads user lookup.

## Supported platforms

There are 63 active operations across 14 resources.

| Platform | Operations | Examples |
|---|---|---|
| Threads | 6 | Search Posts, Search Users, Get Many Posts |
| Instagram | 5 | Get User, Get Post, Search Tags |
| Facebook | 8 | Get User, Search Posts, Marketplace |
| X / Twitter | 4 | Get User, Get Post, Search Posts |
| TikTok | 6 | Get User, Get Video, Search Videos, Subtitles |
| YouTube | 5 | Get Channel, Get Video, Transcription |
| Reddit | 6 | Get Subreddit, Get User, Search Posts |
| LinkedIn | 7 | Get User, Get Company, Search Jobs |
| PTT | 4 | Get Board, Get Post, Search |
| Google Maps | 2 | Search Places, Get Place |
| Trustpilot | 5 | Get Business, Get Reviews, Search |
| Job104 | 2 | Search Jobs, Get Job |
| 591 Rent | 2 | Search Listings, Get Listing |
| Web Fetch | 1 | Fetch Page |

### Threads search

**Search Posts** fetches one public sample per input item. A successful call
costs 3 credits, including an empty or partial response. Both search types
default to 10 posts.

| Search type | Count | Time filters |
|---|---|---|
| Top (default) | 1 to 25 | Omit Since and Until |
| Recent | 1 to 200 | Optional inclusive bounds with a timezone, such as `2026-12-15T08:00:00+08:00` |

Keep Since at or before Until. In expressions, use `{{ $now.toISO() }}` to
supply a timestamp and keep large IDs as strings throughout the workflow.
Remove an optional filter to use its default. A configured Count or date that
evaluates to a missing value fails before that search is sent.

Use **Include Search Metadata** to decide how a
downstream node handles incomplete batches.

- **Off** (default). Each entry in `posts` becomes one item. An empty list
  produces zero items with n8n's default output settings. Partial batches can
  still return posts.
- **On**. One item holds both `posts` and `search`, even if the list is empty.
  Check `search.partial`, `search.requestedCount` and `search.returnedCount`
  before splitting the posts. A shorter list alone does not indicate a partial
  response. Missing or inconsistent metadata fails the full-batch operation.

**Search Users** returns one batch. Count accepts 1 to 25 profiles and
defaults to 10. **Get User Posts** returns the first public batch without a count or cursor.
Repeated runs may return the same posts. **Get Many Posts** takes comma-separated
post IDs or shortcodes and costs 2 credits per requested entry on success.
Remove duplicates before submitting. Obsolete Mode and Country fields are
ignored by the current node.

### Saved workflows

The following operation IDs still load. They stop locally with an explanation
before the node issues an API request. Choose a replacement explicitly.

| Retired operation | Alternative |
|---|---|
| Threads Get User Replies | For replies to a known post, use HTTP Request with `GET /threads/posts/{postId}/replies`. This only covers that post. |
| Threads Get Public Feed | Use Search Posts with a keyword to collect a public sample. |
| TikTok Get Categories | Use Search Videos with a keyword and set Count before running. |

### Other batch controls

- **TikTok**. Search Videos accepts 1 to 30 videos. A successful call costs 2
  credits per video requested. Omitting Count requests 20 videos (40 credits).
  Get User Videos accepts 1 to 50 videos and defaults to 30.
- **PTT**. Get Board Posts and Search Posts accept 1 to 40 posts and default to
  20. Omit Page for the latest board posts. An explicit Page is a PTT index number.
- **Google Maps**. Search Places emits one item per place. A direct match
  produces one item and an empty list produces none.
- **Facebook Marketplace**. Location defaults to `taipei`. Set a location
  explicitly when searching another market.

## Pagination and request cost

Each page is a separate API request and can consume credits. With **Return All**
off, **Limit** caps the number of output items per input (default 50). Turn on **Return All** to follow
available pages on these operations.

| Platform | Operations | Next page |
|---|---|---|
| Instagram | Get User Posts, Get Post Comments | `nextCursor` |
| X | Get User Posts, Search Posts | `nextCursor` |
| TikTok | Get Video Comments | `cursor` and `hasMore` |
| Reddit | Get Subreddit Posts, Get User Posts, Search Posts | `after` |
| Trustpilot | Get Business Reviews, Search Businesses | Page number up to 100 |

The node stops on an empty page, a terminal response or a repeated cursor.
Canceling an execution stops further page requests. A failed page fails the
operation. Other operations fetch a single batch, including endpoints that
accept a manual offset or page number. An installed node needs a package update
to pick up these changes.

Count controls the API request. Limit only caps the output and cannot reduce
the cost of a batch. For example, TikTok Search Videos with Limit 1 and no Count
still requests 20 videos. A workflow retry can repeat successful requests and
incur additional charges. Check how many items enter the node and review the
previous execution before enabling retries. With several input items, a failed
validation only protects the affected input. Other searches in the same run can
already have succeeded. List items keep their input links even if an earlier
search was empty.

## Resources

- [ByCrawl API Documentation](https://www.bycrawl.com/en/docs)
- [n8n Community Nodes Documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)
