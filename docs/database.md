# Database

PostgreSQL 17 is the source of truth. The local Compose service uses the pgvector image. Drizzle defines the schema in TypeScript; committed SQL migrations are the deployment contract.

## Ownership hierarchy

```text
User -> Workspace -> Knowledge Space
                  -> Conversations -> Messages
                  -> Concepts <-> Knowledge Spaces
```

Repositories scope direct resource reads through the workspace owner. Association services must verify that both sides belong to the same workspace before inserting a link; possession of a UUID is never authorization.

## Domain tables

- `users`: account identity and password hash; email is case-insensitively unique.
- `user_sessions`: hashed opaque session tokens with expiry and last-use timestamps; deleting a user revokes all sessions.
- `workspaces`: account-owned isolation boundary.
- `knowledge_spaces`: named contexts inside a workspace.
- `conversations`: provider metadata, import identity, hashes, counts, and timestamps.
- `messages`: immutable chronological content with a unique position and content hash per conversation.
- `message_embeddings`: versioned 384-dimensional message vectors keyed by message and local model.
- `topics`: conversation-derived topic spans in a knowledge space.
- `concepts`: workspace-scoped canonical semantic identities with confidence and soft-archive/merge state.
- `concept_embeddings`: versioned 384-dimensional concept vectors keyed by concept and local model.
- `concept_spaces`: many-to-many placement of concepts in knowledge spaces.
- `relationships`: typed, directed graph edges with confidence, provenance of creation, and review state.
- `claims`: source-backed statements associated with a concept.
- `sources`: evidence links from concepts or claims to an exact conversation message range and extractor version.
- `knowledge_suggestions`: pending or terminal human-review proposals with confidence, rationale, structured payload, reviewer, and an optional pending-only idempotency key.
- `notes`: user-authored text kept separate from extracted knowledge.
- `tasks`: user intentions and learning actions kept separate from notes and knowledge.
- `conflicts`: possible contradictions between claims; no automatic truth decision.
- `revisions`: append-only events for user/system changes, moves, merges, and archive actions.
- `import_jobs`: idempotent import lifecycle records with source label, real processing counts, terminal errors, and review-required state.

## Core constraints

- UUID primary keys and timezone-aware timestamps are used consistently.
- Confidence values are constrained to the inclusive range `0..1`.
- Message positions and source ranges cannot be negative or reversed.
- Relationships and conflict pairs cannot point to the same entity twice.
- A merged concept must reference a different merge target; active/archived concepts cannot have one.
- Suggestion review timestamps and task completion timestamps must agree with their terminal state.
- Re-running suggestion generation cannot duplicate the same pending inbox item; terminal history remains immutable and does not block later evidence from creating a new proposal.
- Provider external IDs, message positions, normalized concept names, graph edges, and import idempotency keys have scoped unique indexes.
- Concept and message vectors use HNSW cosine indexes; their content hashes make stale embeddings detectable.
- Knowledge entity deletion is normally soft. Account/workspace deletion cascades owned data; deleting a conversation removes its messages and evidence but concepts survive while other evidence remains.

## Migration workflow

```text
pnpm db:check
pnpm db:generate
pnpm db:migrate
```

The initial migration creates the domain enums and core tables. Phase 4 adds the `vector` extension, two embedding tables, unique model-version keys, and HNSW cosine indexes. Phase 5 adds pending-suggestion idempotency. Phase 6 adds hashed user sessions and their expiry indexes. Phase 10 adds weighted GIN full-text expression indexes for concepts, conversation titles/external IDs, and message content. `DATABASE_URL` is required only when applying migrations or opening a client connection.

## Search queries

Full-text queries use parameterized `websearch_to_tsquery('simple', ...)` expressions that match the committed GIN index expressions. Concept and conversation names receive a higher document weight than descriptions or external IDs. Semantic queries use the existing model-versioned HNSW cosine indexes. Candidate merging and result limits happen after owner, workspace/space, provider, source, and entity-kind filters are applied.

## Knowledge Inbox transactions

Only a workspace owner can edit or decide an owned suggestion in the current single-owner model. Accepting a new concept attaches it to the knowledge space. Accepting a relationship or move creates an accepted graph edge. Accepting a merge reassigns sources, claims, notes, tasks, knowledge-space membership, relationships, and pending suggestions before soft-marking the source concept as merged. Affected concept embeddings are invalidated for regeneration. Every edit, decision, move, relationship acceptance, and merge records a revision; corrected candidates are retained in the suggestion revision history.

The PostgreSQL integration suite is enabled only when `TEST_DATABASE_URL` is set. It must point to an isolated, already migrated disposable database because the suite writes fixture rows. Without it, pure review-planning, schema, migration-history, and engine tests still run, while the database integration suite is reported as skipped.

## Conversation import transactions

Validated files and normalized shared links are first compared with owned conversation checkpoints already stored for the same provider and external ID. Conversation and message content hashes produce a deterministic new/changed/unchanged/removed plan. The workspace-scoped import job then receives a version-aware idempotency key. Processed records are committed together: conversations, ordered messages, affected message embeddings, concepts, concept embeddings, exact-range sources, pending suggestions, and revisions. Unchanged messages and embeddings are not rewritten. Edited or removed message ranges invalidate their old sources before replacement evidence is inserted. A locked conversation-hash check rejects concurrent stale plans.

The import job becomes `REVIEW_REQUIRED` when uncertain changes were created, otherwise `COMPLETED`; `processed_message_count` records only new and changed messages. A failed idempotent job can be retried after its bounded error state is cleared. Persistence failures mark the job `FAILED` with a bounded error code/message. Raw upload bytes and fetched provider responses are not stored on disk or in PostgreSQL. The existing hash, position, timestamp, and idempotency columns support this behavior without a schema migration.

Guest imports bypass this transaction boundary entirely. They run normalization and deterministic analysis in memory, return a temporary snapshot, and create no PostgreSQL rows. Only authenticated account routes use the repositories described above.

## Drizzle choice

Drizzle was selected over Prisma because the graph edge model, partial indexes, expression indexes, PostgreSQL checks, and later pgvector definitions remain explicit in TypeScript and inspectable SQL. Repositories still form the application boundary so ORM queries do not leak into HTTP handlers.
