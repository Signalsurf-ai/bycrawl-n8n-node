# n8n-nodes-bycrawl

This is an n8n community node that lets you use the [ByCrawl](https://bycrawl.com) API to crawl social media and web data in your n8n workflows.

## Installation

In n8n, go to **Settings > Community Nodes** and install:

```
@bycrawl/n8n-nodes-bycrawl
```

## Credentials

You need a ByCrawl API key to use this node.

1. Sign up at [https://bycrawl.com](https://bycrawl.com) to get one.
2. In n8n, go to **Credentials** and create a new **ByCrawl API** credential.
3. Paste your API key and save.

## Supported Platforms

| Platform | Operations | Examples |
|---|---|---|
| Threads | 6 | Get User, Search Posts, Search Users |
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

Threads Get User Replies, Threads Get Public Feed and TikTok Get Categories
remain in the node for saved workflow compatibility. The current gateway
no longer serves these operations.

## Resources

- [ByCrawl API Documentation](https://bycrawl.com/en/docs)
- [n8n Community Nodes Documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)

## Pagination and request cost

Each page is a separate API request and can consume credits. With **Return All**
off, **Limit** caps the number of output items. Turn on **Return All** to follow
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

### Threads user posts

Get User Posts returns the first public batch only. It has no pagination or
custom count. Return All and Limit are hidden. Existing operation IDs and
`posts` unwrapping stay unchanged. Repeat runs fetch the first batch again.
