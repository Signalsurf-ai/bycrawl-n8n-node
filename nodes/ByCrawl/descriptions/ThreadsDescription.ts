import { INodeProperties } from 'n8n-workflow';
import { checkThreads, retired, threadsSearchResults } from '../OperationChecks';

export const threadsOperations: INodeProperties[] = [
  {
    displayName: 'Operation',
    name: 'operation',
    type: 'options',
    noDataExpression: true,
    displayOptions: {
      show: { resource: ['threads'] },
    },
    options: [
      {
        name: 'Get User',
        value: 'getUser',
        description: 'Get a Threads user profile',
        action: 'Get a Threads user profile',
        routing: {
          send: { preSend: [checkThreads] },
          request: {
            method: 'GET',
            url: '=/threads/users/{{$parameter["username"]}}',
          },
        },
      },
      {
        name: 'Get User Posts',
        value: 'getUserPosts',
        description: 'Get the first public batch of user posts. Pagination and complete history are unavailable.',
        action: 'Get posts by a Threads user',
        routing: {
          send: { preSend: [checkThreads] },
          request: {
            method: 'GET',
            url: '=/threads/users/{{$parameter["username"]}}/posts',
          },
          output: {
            postReceive: [
              {
                type: 'rootProperty',
                properties: {
                  property: 'posts',
                },
              },
            ],
          },
        },
      },
      {
        name: 'Get User Replies (Retired)',
        value: 'getUserReplies',
        description: 'Threads user replies are retired. To read replies to a known post ID, use HTTP Request with /threads/posts/{postId}/replies.',
        action: 'Get User Replies (retired)',
        routing: {
          send: { preSend: [retired('Threads user replies are retired. To read replies to a known post ID, use HTTP Request with /threads/posts/{postId}/replies.')] },
        },
      },
      {
        name: 'Get Post',
        value: 'getPost',
        description: 'Get a single Threads post by ID',
        action: 'Get a Threads post',
        routing: {
          send: { preSend: [checkThreads] },
          request: {
            method: 'GET',
            url: '=/threads/posts/{{$parameter["postId"]}}',
          },
        },
      },
      {
        name: 'Get Many Posts',
        value: 'getManyPosts',
        description: 'Get multiple Threads posts by ID or shortcode. A successful call costs 2 credits per requested entry.',
        action: 'Get multiple Threads posts',
        routing: {
          send: { preSend: [checkThreads] },
          request: {
            method: 'GET',
            url: '/threads/posts',
            qs: {
              ids: '={{$parameter["postIds"]}}',
            },
          },
        },
      },
      {
        name: 'Search Posts',
        value: 'searchPosts',
        description: 'One public batch. A successful Top or Recent search costs 3 credits, including empty and partial results.',
        action: 'Search Threads posts',
        routing: {
          send: { preSend: [checkThreads] },
          request: {
            method: 'GET',
            url: '/threads/posts/search',
            qs: {
              q: '={{$parameter["query"]}}',
            },
          },
          output: { postReceive: [threadsSearchResults] },
        },
      },
      {
        name: 'Search Users',
        value: 'searchUsers',
        description: 'Search Threads users by keyword',
        action: 'Search Threads users',
        routing: {
          request: {
            method: 'GET',
            url: '/threads/users/search',
            qs: {
              q: '={{$parameter["query"]}}',
            },
          },
          send: { preSend: [checkThreads] },
          output: {
            postReceive: [
              {
                type: 'rootProperty',
                properties: {
                  property: 'users',
                },
              },
            ],
          },
        },
      },
      {
        name: 'Get Public Feed (Retired)',
        value: 'getPublicFeed',
        description: 'Threads public feed is retired. Use Search Posts with a keyword for a public sample.',
        action: 'Get Public Feed (retired)',
        routing: {
          send: { preSend: [retired('Threads public feed is retired. Use Search Posts with a keyword for a public sample.')] },
        },
      },
    ],
    default: 'getUser',
  },
];

export const threadsFields: INodeProperties[] = [
  {
    displayName: 'Username',
    name: 'username',
    type: 'string',
    required: true,
    default: '',
    displayOptions: {
      show: {
        resource: ['threads'],
        operation: ['getUser', 'getUserPosts'],
      },
    },
    description: 'The Threads username (without @)',
  },
  {
    displayName: 'Post ID',
    name: 'postId',
    type: 'string',
    required: true,
    default: '',
    displayOptions: {
      show: {
        resource: ['threads'],
        operation: ['getPost'],
      },
    },
    description: 'The Threads post ID or shortcode',
  },
  {
    displayName: 'Post IDs',
    name: 'postIds',
    type: 'string',
    required: true,
    default: '',
    displayOptions: {
      show: {
        resource: ['threads'],
        operation: ['getManyPosts'],
      },
    },
    description: 'Comma-separated Threads post IDs or shortcodes. Remove duplicates before requesting.',
  },
  {
    displayName: 'Query',
    name: 'query',
    type: 'string',
    required: true,
    default: '',
    displayOptions: {
      show: {
        resource: ['threads'],
        operation: ['searchPosts', 'searchUsers'],
      },
    },
    description: 'Search keyword',
  },
  {
    displayName: 'Count',
    name: 'userCount',
    type: 'number',
    typeOptions: { minValue: 1, maxValue: 25 },
    default: 10,
    displayOptions: { show: { resource: ['threads'], operation: ['searchUsers'] } },
    description: 'Maximum number of profiles in a single batch',
    routing: { request: { qs: { count: '={{$value}}' } } },
  },
  {
    displayName: 'Include Search Metadata',
    name: 'includeSearchMetadata',
    type: 'boolean',
    default: false,
    displayOptions: { show: { resource: ['threads'], operation: ['searchPosts'] } },
    description: 'Whether to keep one item with posts and search details, even for empty or incomplete batches. By default each post becomes one output item.',
  },
  {
    displayName: 'Search Options',
    name: 'searchOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['threads'],
        operation: ['searchPosts'],
      },
    },
    options: [
      {
        displayName: 'Search Type',
        name: 'searchType',
        type: 'options',
        options: [
          { name: 'Top (Relevance)', value: 'top' },
          { name: 'Recent (Chronological)', value: 'recent' },
        ],
        default: 'top',
        description: 'Top is the default. Choose Recent for time filters or more than 25 posts.',
        routing: {
          request: {
            qs: { search_type: '={{$value}}' },
          },
        },
      },
      {
        displayName: 'Count',
        name: 'count',
        type: 'number',
        typeOptions: { minValue: 1, maxValue: 200 },
        default: 10,
        description: 'Maximum 25 for Top and 200 for Recent. Default 10. Each successful call costs 3 credits.',
        routing: {
          request: {
            qs: { count: '={{$value}}' },
          },
        },
      },
      {
        displayName: 'Since',
        name: 'since',
        type: 'dateTime',
        default: '',
        description: 'Start time with timezone, for Recent searches only',
        routing: {
          request: {
            qs: { since: '={{$value}}' },
          },
        },
      },
      {
        displayName: 'Until',
        name: 'until',
        type: 'dateTime',
        default: '',
        description: 'End time with timezone, for Recent searches only',
        routing: {
          request: {
            qs: { until: '={{$value}}' },
          },
        },
      },
    ],
  },
];
