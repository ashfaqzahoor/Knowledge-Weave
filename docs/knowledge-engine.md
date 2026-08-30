# Knowledge Engine

The knowledge engine is a package independent from HTTP, provider adapters, and persistence details. Its planned deterministic pipeline is:

```text
cleaning -> segmentation -> extraction -> deduplication
         -> relationships -> hierarchy -> confidence -> persistence
```

Every inferred result will be explainable through signals, confidence, and source references. Low-confidence or destructive changes will be proposed through the Knowledge Inbox rather than silently applied.

The engine must preserve chronological source order separately from semantic learning order. A concept can have sources from multiple providers without being duplicated by provider.
