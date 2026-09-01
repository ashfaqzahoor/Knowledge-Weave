# Architecture

## Decision summary

Knowledge Weave begins as a modular monolith. This keeps transactions, authorization, and local development straightforward while preserving boundaries that could be extracted later if scale requires it.

```text
React web app -> Fastify API -> application modules
                                |-> importers
                                |-> knowledge engine
                                `-> PostgreSQL + pgvector
```

## Dependency direction

- Web code communicates through typed HTTP contracts and does not access the database.
- API modules orchestrate application behavior; provider parsing and knowledge logic do not live in controllers.
- Importers produce a provider-independent normalized conversation representation.
- The knowledge engine consumes normalized data and does not depend on a provider or HTTP framework.
- The database package owns schema, migrations, and repositories.
- Shared and validation packages contain stable cross-boundary primitives only.

## Data model direction

Knowledge is a graph. Typed relationships connect concepts; hierarchy is a projection, not the source of truth. Conversations and messages preserve chronological order and provenance. Knowledge, user notes, and tasks are distinct domains.

## Technology decisions

- TypeScript is strict across every workspace.
- Fastify provides structured logging, request IDs, schema-friendly APIs, and injection-based integration tests.
- Drizzle ORM owns the Phase 1 schema because it keeps PostgreSQL features, indexes, check constraints, and graph-edge tables visible in TypeScript and generated SQL without a separate schema language.
- PostgreSQL is the source of truth; pgvector stores concept and message embeddings for semantic retrieval.
- Deterministic algorithms precede optional local or hosted model reasoning.

## Normalized import boundary

Phase 2 introduces a strict fixture adapter that produces normalized conversations before any knowledge processing occurs. It validates provider and role enums, preserves source order and metadata, cleans representation-level text noise, and computes SHA-256 identities from canonical content.

Message identity includes provider, source conversation ID, role, original position, and cleaned content. Conversation identity includes provider, source conversation ID, optional title, and the ordered message identities. Length-prefixed hash fields prevent delimiter ambiguity.

The normalized representation deliberately contains no concepts, hierarchy, relationships, claims, decisions, or tasks. Those remain outputs of later knowledge-engine stages, so imported fixture labels cannot become interface knowledge by accident.

## Knowledge-engine V0 boundary

The Phase 3 engine consumes normalized importer records through a workspace dependency and returns an immutable-style result containing segments, concept candidates, similarity records, duplicate candidates, consolidated concepts, co-occurrence relationships, and ranked hierarchy candidates.

The engine is a pure deterministic transformation: it performs no I/O, persistence, network access, provider inspection, or golden-data lookup. Re-running the same normalized input returns an identical result. Later application code can persist or review that result without moving provider or database concerns into the engine.

## Local retrieval boundary

Phase 4 adds a deterministic local feature-hashing embedding model. It derives token, adjacent-token, and character features from imported evidence, projects them into 384 dimensions, and normalizes the result for cosine search. It requires no hosted model, network request, paid API, or configured domain vocabulary.

The engine can build an in-memory retrieval index for related concepts, duplicate candidates, parent candidates, and source-addressable message search. The database package separately owns versioned pgvector persistence and owner/workspace-scoped nearest-neighbor queries. This keeps embedding generation independent from storage while allowing the same vectors to be persisted by application orchestration.

## Human review boundary

Phase 5 converts engine results into deterministic `NEW_CONCEPT`, `MERGE_CONCEPT`, `MOVE_CONCEPT`, and `NEW_RELATIONSHIP` drafts. A single confidence policy classifies each draft as safe to auto-accept, requiring review, or too weak to surface. Only explicitly configured, non-destructive types can be auto-accepted; merges, moves, and relationships remain human-reviewed even at high confidence.

`KnowledgeInboxService` is the transactional persistence boundary. It scopes reads through workspace ownership, enforces one terminal review decision, supports corrected candidates/payloads, and records revisions for edits and decisions. Accepted graph changes are applied in the same transaction as their review state.

## Core web application boundary

Phase 6 exposes owned application behavior through `/api/v1` and consumes it through a React Query client. Opaque sessions are persisted as hashes; HTTP handlers recover the current user before every owned repository call. The web application never imports database code or invents domain categories.

The knowledge tree is a presentation derived at request time from active concepts and accepted `PART_OF` relationships. Cycle-safe client projection keeps malformed or multi-parent data visible without treating the tree as the graph's source of truth. Concept details preserve exact source message ranges. Notes and tasks remain visually and structurally distinct from extracted knowledge. Graph View is not part of this phase.

## File import boundary

Phase 7 adds isolated JSON, Markdown, and TXT adapters inside `packages/importers`. Every adapter returns the same `NormalizedConversation` contract consumed by the existing deterministic engine. HTTP handlers do not parse conversation syntax, and the engine does not inspect filenames or upload metadata.

## Shared-link provider boundaries

Phase 8 adds provider adapters without changing the normalized contract. The ChatGPT adapter owns active-branch selection from a public share response. The Claude adapter owns ordered snapshot-message parsing from a public `claude.ai/share/<UUID>` link. The Gemini adapter owns ordered `share-turn-viewer` parsing from public Gemini HTML. Each adapter separately owns URL detection, exact-domain/path validation, endpoint derivation, provider-response parsing, and normalization. Shared network code applies public-DNS enforcement, response limits, timeouts, content-type validation, and disabled redirects consistently. Gemini's current `share.gemini.google` alias is resolved only when it returns one explicit redirect to an exact `gemini.google.com/share/<id>` destination. Fixture tests capture each provider response shape.

The application-level shared-link importer detects ChatGPT, Claude, or Gemini, then supplies the normalized conversation to the same import processor used by every other source. Provider parsing cannot introduce knowledge categories or bypass source-backed analysis. If a Gemini response contains only Google's client shell, the importer stops with a JSON/Markdown/TXT upload fallback rather than using cookies or browser automation.

## Guest experience boundary

Guest mode uses the same importer and knowledge-engine packages but deliberately stops before repository persistence. The API returns a temporary analysis snapshot to the browser, where React memory owns the knowledge view, reviews, notes, tasks, and search state. Guest routes do not receive a database repository and cannot create account-owned records. Authenticated routes retain the existing owned repository and transactional persistence path. Signing in starts the persistent experience; temporary guest state is not silently copied into an account.

`FileImportService` orchestrates validation, normalization, engine execution, local embeddings, confidence suggestions, and persistence. `ImportRepository` owns the database transaction that stores ordered conversations/messages, exact concept sources, embeddings, auto-accepted safe placements, pending review suggestions, revisions, and final job state. Idempotency is keyed by knowledge space plus file bytes. Provider remains metadata and never becomes hierarchy.

## Incremental re-import boundary

Phase 9 identifies a persisted conversation by workspace, provider, and external conversation ID, then compares every normalized message position and SHA-256 content hash. The resulting plan explicitly separates new, changed, unchanged, and removed positions. Only new and changed messages receive fresh embeddings and knowledge analysis; the analysis window includes the preceding user exchange and following assistant turns so appended answers retain conversational meaning.

Persistence locks the existing conversation, verifies that its previously planned content hash has not changed, removes provenance ranges affected by edited or deleted messages, upserts only changed rows, and leaves unchanged message embeddings intact. Exact duplicate sources and suggestions remain idempotent. Shared-link job identity includes normalized content, while a prior stored hash distinguishes later versions and prevents an older completed job from masking a new update. These rules operate on source identity and content only; no provider name or example topic becomes a knowledge category.

## Search boundary

Phase 10 keeps query orchestration in `KnowledgeSearchService` and owned SQL/vector retrieval in `SearchRepository`. Text mode uses PostgreSQL `websearch_to_tsquery` against weighted concept, conversation, and message documents backed by GIN expression indexes. Semantic mode embeds only the query with the existing deterministic local model and compares it with persisted pgvector concept/message embeddings. Hybrid mode merges both candidate streams by stable entity identity and records whether each result matched text, meaning, or both.

Every request begins from an authenticated owned knowledge space. The caller can explicitly keep scope in that space or widen it to the containing owned workspace, then restrict by provider, result kind, or one source conversation. Search results carry the target knowledge-space identity needed for safe navigation. Message and conversation results link to an owned source-context endpoint instead of exposing raw identifiers without authorization.

## Local reasoning boundary

Phase 11 adds a small `ReasoningProvider` interface after deterministic engine execution. Disabled mode returns no enhancement, deterministic mode provides an explainable non-model implementation, and `OllamaReasoningProvider` sends bounded concept records and evidence signals to a configured loopback Ollama process. The import processor owns orchestration; provider transport does not enter extraction, persistence, HTTP controllers, or provider adapters.

Only deterministically ambiguous review cases are eligible: non-decisive duplicate candidates, uncertain or closely ranked parent placements, and lower-confidence co-occurrence relationships. New concepts and decisive cases do not invoke reasoning. A configurable per-import ceiling bounds work. Successful structured decisions enrich the existing suggestion rationale and payload, while the original deterministic confidence and `REVIEW` recommendation remain unchanged. Provider failure retains the deterministic suggestion with an unavailable marker, so optional reasoning cannot block knowledge import.
