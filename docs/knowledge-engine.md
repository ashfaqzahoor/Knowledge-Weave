# Knowledge Engine

The knowledge engine is a package independent from HTTP, provider adapters, and persistence details. Its planned deterministic pipeline is:

```text
cleaning -> segmentation -> extraction -> deduplication
         -> relationships -> hierarchy -> confidence -> persistence
```

Every inferred result will be explainable through signals, confidence, and source references. Low-confidence or destructive changes will be proposed through the Knowledge Inbox rather than silently applied.

The engine must preserve chronological source order separately from semantic learning order. A concept can have sources from multiple providers without being duplicated by provider.

## Evaluation foundation

`test-data/conversations/technical-foundations.json` contains 20 synthetic cross-provider conversations. The paired golden graph defines expected concepts, typed relationships, duplicate decisions, exact source ranges, a possible conflict, a project decision, a task, ignored small talk, and inert prompt-injection data.

The dataset intentionally makes false merges costly: JWT phrasing should consolidate, while OAuth and OpenID Connect must remain distinct. Engine phases must report measurable output against this fixture instead of relying on visual judgment.
