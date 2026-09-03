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

Phase 10 reuses the same deterministic query embedding in persistent search. PostgreSQL compares it with stored concept and message vectors; no hosted model, provider API, fixed subject hierarchy, or paid service is involved. Hybrid ranking combines these semantic candidates with PostgreSQL full-text candidates while preserving each result's original concept or message provenance.

## Phase 5 confidence and suggestions

Confidence thresholds live in one validated policy rather than being repeated throughout the engine. The default policy sends scores below `0.65` to ignore, scores from `0.65` through `0.89` to review, and allows explicitly safe types at `0.90` or above to auto-accept. `NEW_CONCEPT` is the only default auto-accept type. Merge, move, and relationship changes always require review because similarity alone is not authority to mutate the graph.

New-concept confidence combines extraction score, source breadth, and provider breadth. Merge confidence preserves the duplicate detector score. Move and relationship suggestions preserve their explainable hierarchy/co-occurrence confidence and signals. Every draft includes stable identity, rationale, evidence signals, and exact sources. Tests prove deterministic output, a review-only ambiguous merge, centralized threshold overrides, and operation on a novel ceramics knowledge space without configured vocabulary.

## Phase 11 optional local reasoning

`ReasoningProvider` defines two bounded operations: comparing two concept records and classifying a proposed relationship. `DisabledReasoningProvider` is the default, `DeterministicReasoningProvider` implements the contract from existing evidence signals, and `OllamaReasoningProvider` uses Ollama's local non-streaming chat endpoint. Both result shapes are strict Zod schemas, and Ollama receives the matching JSON schema as its requested output format.

Reasoning runs after deterministic suggestions are created and only for ambiguous review cases, up to a configured limit. It receives concept names, aliases, scores, and explainable signals—not whole conversations or a configured topic vocabulary. Its output is supplementary evidence: it never changes the deterministic confidence, never changes `REVIEW` into automatic acceptance, and never directly mutates the graph. Invalid or unavailable model output leaves the deterministic suggestion intact.

## Phase 7 file-import execution

JSON, Markdown, and TXT adapters all produce the same normalized input already covered by engine golden tests. Phase 7 runs the engine once per accepted file, generates deterministic confidence drafts, creates 384-dimensional local embeddings, and persists exact source ranges. The engine never executes instructions contained in uploaded text and makes no network or paid-model calls.

## Phase 8 shared-link execution

The ChatGPT adapter normalizes the active branch of a public conversation. The Claude adapter normalizes the ordered messages in a public shared snapshot. Both preserve a canonical source URL and provider metadata without supplying concepts, hierarchy labels, or provider-specific taxonomy. The same deterministic engine discovers candidate knowledge from the real message text, and the same confidence policy decides whether each change is safe, reviewable, or ignored.

## Phase 14 Ask My Knowledge retrieval and synthesis

Ask My Knowledge enables users to query their accumulated knowledge graph and sources with natural questions:

```text
Question -> Concept Retrieval (Text + 384-d vectors)
         -> Message & Evidence Retrieval
         -> Grounded Answer Synthesis
```

The engine provides dual-path answer generation:

1. **Deterministic knowledge synthesis**: Operates offline with zero external or paid AI models required. Synthesizes an overview based strictly on matched concept nodes, descriptions, and message evidence.
2. **Local reasoning provider**: When Ollama is configured, generates answers constrained strictly by schema validation and prompt-injection defenses (treating user conversation data as inert text).
3. **Source Traceability & Gaps**: Every statement links to source conversations, message positions, and providers. Potential missing areas or single-source concepts are identified as recommendations, clearly separated from historical evidence.

## Phase 15 Decision Memory

Decision Memory identifies, stores, and answers questions about architectural and technical choices:

```text
Conversation Messages -> Decision Extraction (Patterns & Rationale detection)
                      -> Alternatives & Trade-offs identification
                      -> Storage in Decision Repository
                      -> Query: "Why did I choose X?"
```

- **Extraction**: Discovers technical decisions (e.g., *"We decided to use PostgreSQL instead of MongoDB"*), lists of rationale reasons, and rejected alternatives.
- **Provenance**: Every recorded decision links to the exact conversation, provider, and message position.
- **Querying**: Fast text and keyword matching allows users to ask questions like *"Why did I choose PostgreSQL?"* and receive a synthesized answer highlighting the recorded rationale and alternatives.

## Current limitations

The engine emits drafts; application persistence decides whether and how to store them. Reviewed concept, relationship, placement, and merge changes are exposed through the core API/UI, but the engine does not yet resolve claims or extract decisions/tasks. The local feature-hashing model is an offline baseline, not a claim of transformer-level synonym understanding. Ollama quality and latency depend on the user's selected local model and hardware.
