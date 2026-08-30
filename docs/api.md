# API

## Conventions

- Base path for product endpoints: `/api/v1`
- Health endpoint: `GET /health`
- JSON errors have an `error.code`, user-safe `error.message`, and request ID when available.
- Request payloads and environment configuration are validated at runtime.
- Stack traces are not returned to clients.

## Health

`GET /health` returns HTTP 200:

```json
{
  "service": "conversation-knowledge-api",
  "status": "ok"
}
```

Phase 5 implements the ownership-scoped Knowledge Inbox service and review transactions without exposing unauthenticated routes. Phase 6 will add authenticated REST handlers for listing, editing, accepting, rejecting, ignoring, moving, and merging suggestions.
