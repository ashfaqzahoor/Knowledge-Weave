# API

## Conventions

- Base path for product endpoints: `/api/v1`
- Health endpoint: `GET /health`
- JSON errors have an `error.code`, user-safe `error.message`, and request ID when available.
- Request payloads and environment configuration are validated at runtime.
- Stack traces are not returned to clients.
- Product routes use an HttpOnly opaque session cookie. State-changing requests must carry the configured web origin.

## Health

`GET /health` returns HTTP 200:

```json
{
  "service": "conversation-knowledge-api",
  "status": "ok"
}
```

## Authentication

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

Passwords require at least 12 characters and are stored as salted scrypt hashes. Successful registration or login returns the current user and sets the session cookie.

## Owned resources

- `GET|POST /api/v1/workspaces`
- `GET|POST /api/v1/workspaces/:workspaceId/knowledge-spaces`
- `GET /api/v1/knowledge-spaces/:spaceId/overview`
- `GET /api/v1/knowledge-spaces/:spaceId/concepts/:conceptId`
- `GET /api/v1/knowledge-spaces/:spaceId/inbox`
- `POST /api/v1/inbox/:id/review`
- `GET|POST /api/v1/knowledge-spaces/:spaceId/notes`
- `GET|POST /api/v1/knowledge-spaces/:spaceId/tasks`
- `PATCH /api/v1/tasks/:id`
- `POST /api/v1/knowledge-spaces/:spaceId/search`
- `GET /api/v1/knowledge-spaces/:spaceId/search/sources`
- `GET /api/v1/knowledge-spaces/:spaceId/conversations/:conversationId`
- `POST /api/v1/knowledge-spaces/:spaceId/imports/file`
- `POST /api/v1/knowledge-spaces/:spaceId/imports/url`
- `POST /api/v1/guest/imports/file`
- `POST /api/v1/guest/imports/url`

Resource identifiers are never authorization by themselves. Each database path joins through the authenticated user's workspace ownership. The overview returns real concepts and accepted hierarchy edges; it does not return built-in example categories.

Import responses are unchanged when optional local reasoning is enabled. For deterministically ambiguous review suggestions, a successful local result appears as supporting rationale and structured `payload.reasoning` metadata in the Knowledge Inbox record. It never changes a review-required operation into an automatic action. An unavailable optional provider preserves the deterministic suggestion with an `UNAVAILABLE` reasoning marker.

## Search transport

`POST /api/v1/knowledge-spaces/:spaceId/search` accepts a JSON body with a required two-to-500-character `q` and the following bounded filters. A body keeps private search terms out of request URLs and routine URL logs.

- `mode=TEXT|SEMANTIC|HYBRID` (default `HYBRID`)
- `scope=SPACE|WORKSPACE` (default `SPACE`)
- `kind=ALL|CONCEPT|MESSAGE|CONVERSATION` (default `ALL`)
- optional `provider=CHATGPT|CLAUDE|GEMINI|OTHER`
- optional UUID `conversationId` source filter
- `limit=1..50` (default `30`)

The response reports the effective query, mode, scope, owned workspace ID, and ranked results. Results include their target knowledge space, relevance score, `TEXT`, `SEMANTIC`, or `HYBRID` match type, and the identifiers required to open a concept or source context. `GET .../search/sources` accepts `scope` and `provider` and returns only owned conversations for the source selector.

`GET /api/v1/knowledge-spaces/:spaceId/conversations/:conversationId` returns the first 50 ordered messages by default. Supplying a non-negative `position` returns a bounded context window around that original message; `context` accepts `1..10` and defaults to three messages on each side. The conversation must belong to the requested owned knowledge space.

## File import transport

The file route accepts an `application/octet-stream` body rather than multipart data. Required metadata is carried in `x-file-name`; the UI also sends `x-file-media-type` and an optional `x-conversation-provider`. Filenames are percent-encoded in transit and decoded before security validation.

The body is limited to 2 MB before parsing. The server verifies the safe basename, allowed extension, reported media type, UTF-8 text content, JSON schema, and a maximum of 5,000 normalized messages. A successful response reports only persisted counts and the real import-job status. Re-uploading identical bytes to the same knowledge space returns the existing job without duplicate processing. A changed JSON conversation with the same provider and external ID is incrementally updated; changed Markdown/TXT bytes form a new source because those formats do not carry a stable external conversation ID.

## Shared-link import transport

`POST /api/v1/knowledge-spaces/:spaceId/imports/url` accepts JSON containing a single `url`. Public ChatGPT, Claude, and Gemini share links are supported. The selected adapter validates the exact HTTPS provider domain and share path, derives an allowlisted provider endpoint, resolves and rejects non-public network addresses, applies a ten-second timeout and a 2 MB response limit, and accepts only the expected JSON or HTML response. Redirects are disabled except for one explicitly validated `share.gemini.google` to `gemini.google.com/share/<id>` alias resolution. ChatGPT's active branch, Claude's ordered snapshot, or Gemini's ordered public turns then enter the same engine and transactional persistence pipeline as file imports. The response identifies `provider` as `CHATGPT`, `CLAUDE`, or `GEMINI`.

Authenticated file and URL import responses include `messageCount`, `processedMessageCount`, `newMessageCount`, `changedMessageCount`, `unchangedMessageCount`, and `removedMessageCount`. Re-import compares stable conversation identity plus message hashes. An unchanged import reports zero processed messages and reuses its completed job. An appended or edited conversation creates a version-specific job and processes only the new or edited positions; removal cleanup is reported separately and is not counted as message analysis.

## Guest analysis transport

The two `/api/v1/guest/imports/*` endpoints apply the same file validation, shared-link security, normalization, and deterministic knowledge analysis without authentication. They return the resulting concepts, relationships, sources, suggestions, and searchable messages directly to the browser. They never create a user, workspace, conversation, import job, embedding, revision, note, task, or other database row. The browser holds the response only in React memory for the current tab.

## Ask transport

`POST /api/v1/knowledge-spaces/:spaceId/ask` accepts a JSON body with a required question (`2..1000` chars), optional `mode` (`HYBRID`, `TEXT`, `SEMANTIC`, default `HYBRID`), optional `scope` (`SPACE`, `WORKSPACE`, default `SPACE`), and optional `limit` (`1..30`, default `12`).

It retrieves relevant concepts and source messages using text and pgvector semantic retrieval, and produces a source-grounded answer. If no local LLM is configured, it falls back to deterministic knowledge graph synthesis. Every result links back to original conversations and message coordinates, and separates historical user evidence from inferred gap recommendations.

## Decisions transport

- `GET /api/v1/knowledge-spaces/:spaceId/decisions`: Lists all recorded architectural and technical decisions in the space, along with rationale bullet points, alternatives considered, source conversation links, and message coordinates.
- `POST /api/v1/knowledge-spaces/:spaceId/decisions/query`: Accepts `{ "query": "Why did I choose X?", "limit": 10 }`. Evaluates recorded decisions against query terms and synthesizes a direct answer explaining why the choice was made, what alternatives were contrasted, and key trade-offs.
