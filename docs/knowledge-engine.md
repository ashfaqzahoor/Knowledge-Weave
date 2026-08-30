# Knowledge Engine

The knowledge engine is a package independent from HTTP, provider adapters, and persistence details. Phase 3 implements this deterministic V0 pipeline:

```text
normalized conversations -> segmentation -> concept candidates
                         -> similarities -> duplicate candidates
                         -> relationships -> hierarchy candidates
```

Every inferred result includes signals, confidence where applicable, and source references. V0 consolidates only exact normalized names and observed acronym/expansion pairs at high confidence. Less certain lexical overlap remains a review candidate; it never silently merges concepts.

The engine must preserve chronological source order separately from semantic learning order. A concept can have sources from multiple providers without being duplicated by provider.

## Phase 2 input contract

The importer package now supplies deterministic `NormalizedConversation` and `NormalizedMessage` records. It preserves provider provenance, external IDs, chronological positions, roles, timestamps, and metadata while normalizing only text representation noise such as line endings, byte-order marks, unsafe control characters, Unicode compatibility forms, and trailing whitespace.

Fixture import does not run this engine and does not produce a knowledge tree. Even fixture fields such as workspace names, tags, and knowledge-space labels remain source metadata only. Prompt-like transcript content is inert data, and short replies remain in chronological context.

## Phase 3 deterministic engine

The engine uses only source titles, normalized message text, message order, and knowledge-space metadata. It does not read fixture tags, conversation IDs, or golden answers as extraction signals. No domain concept list is embedded in the engine.

Segmentation groups user turns with their following replies and starts a new segment only when a substantive turn has near-zero lexical overlap. One-word replies remain attached to their context. Concept candidates come from title-supported terms, acronyms, observed technical names, repeated terms, definition subjects, and qualified noun phrases.

Similarity combines normalized token overlap with acronym/expansion evidence. Relationships record segment or title co-occurrence. Hierarchy output is deliberately a ranked candidate set based on co-occurrence, evidence breadth, directional language, and the imported knowledge-space root; it is not yet an accepted tree.

All source ranges retain provider, conversation identity, optional title/URL, exact message positions and hashes, and extractor version. A metadata-only source is labeled explicitly instead of inventing a message range.

## Evaluation foundation

`test-data/conversations/technical-foundations.json` contains 20 synthetic cross-provider conversations. The paired golden graph defines expected concepts, typed relationships, duplicate decisions, exact source ranges, a possible conflict, a project decision, a task, ignored small talk, and inert prompt-injection data.

The dataset intentionally makes false merges costly: JWT phrasing should consolidate, while OAuth and OpenID Connect must remain distinct. Engine phases must report measurable output against this fixture instead of relying on visual judgment.

The checked-in V0 quality floor requires at least 0.30 concept precision, 0.90 concept recall, 0.40 relationship recall, complete required duplicate merging, zero known false merges, and complete source traceability. Current deterministic fixture results exceed those floors without a hosted model.

## Phase 4 local retrieval

`local-feature-hash-v1` creates deterministic 384-dimensional vectors from token, adjacent-token, and character features. Concept documents are assembled from names, observed aliases, and their exact source evidence. Message documents include the message and its conversation title. The model has no domain concept table and makes no network calls.

`KnowledgeRetrievalIndex` implements cosine-ranked related concepts, alias-aware duplicate candidates, hierarchy-assisted parent candidates, and semantic message search with conversation/message coordinates. The retrieval evaluator reports recall at K for all four paths and mean reciprocal rank. Checked-in fixture tests cover cross-provider technical conversations and a novel woodworking domain.

The database layer stores the same model ID, content hash, and vector in separate concept/message pgvector tables. HNSW cosine indexes support top-K queries, while repository joins enforce owner and workspace scope.

## Current limitations

V0 still emits candidates rather than persisting accepted knowledge automatically. Phase 4 can persist and retrieve embeddings, but it does not resolve claims, extract decisions/tasks, calculate inbox policy, or turn a parent candidate into an accepted hierarchy without review. The local feature-hashing model is an offline baseline, not a claim of transformer-level synonym understanding.
