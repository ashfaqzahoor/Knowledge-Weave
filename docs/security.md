# Security and privacy threat model

Conversation history is sensitive and all imported content is untrusted.

## Current controls

- Environment values are runtime validated; `.env` and credentials are excluded from Git.
- Fastify uses structured logs with authorization, cookies, tokens, and passwords redacted.
- Requests receive IDs, response headers are hardened, CORS is allowlisted, and request bodies are size-limited.
- Client-facing internal errors do not include stack traces.
- The application has no third-party AI integration and does not transmit conversation data externally.
- Initial repositories join resource IDs through workspace ownership instead of trusting a raw identifier.
- Knowledge Inbox edits and decisions lock the owned suggestion, restrict candidate concepts to the same workspace, and require the current workspace owner as reviewer.
- Accepted moves, relationships, and merges are transactional and revision-backed; low-confidence or destructive engine proposals cannot silently mutate knowledge.
- Foreign keys, scoped unique indexes, and check constraints defend core ordering, range, review-state, and graph invariants.

## Threats tracked for feature phases

- Authentication: password guessing, credential stuffing, session theft, fixation, CSRF, and insecure recovery.
- Authorization/IDOR: every resource query must scope ownership to the authenticated account and workspace.
- XSS: imported HTML, Markdown, SVG, links, and code are untrusted and must be safely rendered.
- SSRF: future shared-link import must use HTTPS/provider allowlists, DNS/IP checks, redirect revalidation, timeouts, response limits, and private-network blocking.
- Uploads and ZIP bombs: verify content, cap compressed/decompressed sizes, sanitize names, and prevent traversal or execution.
- Prompt injection: imported instructions remain inert data; model outputs are untrusted suggestions validated before persistence.
- Secrets exposure: never commit or log credentials, tokens, cookies, private notes, or conversation bodies.
- SQL injection: use parameterized ORM queries, validation, ownership filters, and least-privileged credentials.
- Rate abuse: apply stricter limits to authentication, import, and expensive search/processing routes.
- Conversation privacy: minimize retention and third-party disclosure, and make deletion/source effects explicit.

The document will be updated alongside every relevant feature.
