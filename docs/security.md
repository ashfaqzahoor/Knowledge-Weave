# Security and privacy threat model

Conversation history is sensitive and all imported content is untrusted.

## Current controls

- Environment values are runtime validated; `.env` and credentials are excluded from Git.
- Fastify uses structured logs with authorization, cookies, tokens, and passwords redacted.
- Requests receive IDs, response headers are hardened, CORS is allowlisted, and request bodies are size-limited.
- Passwords are salted and hashed with scrypt. Raw passwords are never persisted.
- Sessions use 256-bit random opaque tokens. Only SHA-256 token hashes are stored, sessions expire after 30 days, and cookies are HttpOnly with `SameSite=Lax` plus `Secure` in production.
- State-changing product requests require an exact match with the configured web origin as a CSRF defense.
- Client-facing internal errors do not include stack traces.
- The default application has no model integration enabled and does not transmit conversation data externally. Optional Ollama reasoning accepts only a plain-HTTP loopback URL and sends bounded concept names, aliases, and deterministic signals rather than full conversations.
- Initial repositories join resource IDs through workspace ownership instead of trusting a raw identifier.
- Knowledge Inbox edits and decisions lock the owned suggestion, restrict candidate concepts to the same workspace, and require the current workspace owner as reviewer.
- Accepted moves, relationships, and merges are transactional and revision-backed; low-confidence or destructive engine proposals cannot silently mutate knowledge.
- Foreign keys, scoped unique indexes, and check constraints defend core ordering, range, review-state, and graph invariants.
- File imports require an authenticated owned knowledge space, exact same-origin write protection, and a binary body capped at 2 MB before application parsing.
- Upload validation checks a traversal-free basename, allowlisted extension, compatible media type, strict UTF-8, binary null bytes, strict JSON schema, and a 5,000-message ceiling. MIME type is never trusted alone.
- Raw upload bytes are processed in memory and are not written to disk. JSON/Markdown/TXT content is stored and rendered as inert text; it cannot invoke tools or actions.
- Incremental re-import planning is owner-scoped. Persistence locks the target conversation and verifies its prior content hash before applying message changes, preventing a stale import plan from overwriting a concurrent version. Evidence that overlaps edited or removed messages is deleted transactionally before replacement sources are inserted.
- Search begins from an owned knowledge space and derives any workspace-wide scope from that verified record. Provider, source-conversation, concept, message, and conversation filters remain inside the owned workspace. Private query text is sent in a JSON body instead of the request URL, is length-limited, and remains parameterized in SQL; result counts and source-context windows are bounded. Conversation and message UUIDs never bypass the knowledge-space ownership join.
- Ollama reasoning is disabled by default, has a per-import case ceiling and timeout, uses no tools, and cannot target a remote host. Imported concept names are framed as inert JSON data. Responses and response bodies are bounded, strict Zod validation rejects extra or malformed fields, and model output can only annotate human-review suggestions; it cannot auto-accept or mutate the graph. Provider failure retains deterministic behavior.

## Threats tracked for feature phases

- Authentication: password guessing, credential stuffing, session theft, and insecure recovery remain tracked; production rate limiting and recovery flows are not implemented yet.
- Authorization/IDOR: every resource query must scope ownership to the authenticated account and workspace.
- XSS: imported HTML, Markdown, SVG, links, and code are untrusted and must be safely rendered.
- SSRF: ChatGPT, Claude, and Gemini shared-link imports use exact HTTPS host/path allowlists, derive allowlisted provider endpoints, reject credentials and custom ports, verify every DNS answer is public, time out after ten seconds, and cap responses at 2 MB. Redirects are disabled except for one manually inspected current Gemini alias redirect, whose destination must be an exact canonical Gemini share path and is DNS-checked again. No cookies or authorization headers are forwarded, so private or organization-only shares are never accessed through a user session.
- Uploads and ZIP bombs: verify content, cap compressed/decompressed sizes, sanitize names, and prevent traversal or execution.
- ZIP import is deliberately unsupported. If added later it must use entry-count, path, compressed-size, decompressed-size, ratio, and recursion limits before extraction.
- Prompt injection: imported instructions remain inert data. Optional local reasoning receives narrowly selected concept fields under a data-only instruction; its structured output is untrusted, validated before persistence, and never receives graph-mutation authority.
- Guest isolation: guest imports use the same validation and SSRF controls but have no persistence repository. Results, notes, tasks, and review actions remain browser-memory state and are cleared on refresh or tab closure. Authenticated write routes still require an owned session and exact-origin protection.
- Secrets exposure: never commit or log credentials, tokens, cookies, private notes, or conversation bodies.
- SQL injection: use parameterized ORM queries, validation, ownership filters, and least-privileged credentials.
- Rate abuse: apply stricter limits to authentication, import, and expensive search/processing routes.
- Conversation privacy: minimize retention and third-party disclosure, and make deletion/source effects explicit.

The document will be updated alongside every relevant feature.
