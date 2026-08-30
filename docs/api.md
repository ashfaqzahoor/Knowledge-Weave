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
- `GET /api/v1/knowledge-spaces/:spaceId/search?q=...`

Resource identifiers are never authorization by themselves. Each database path joins through the authenticated user's workspace ownership. The overview returns real concepts and accepted hierarchy edges; it does not return built-in example categories.
