# Curated engine fixtures

This directory is the deterministic evaluation foundation for normalization and knowledge-engine phases.

- `conversations/technical-foundations.json` contains 20 entirely synthetic conversations across simulated ChatGPT, Claude, and Gemini sources.
- `expected-knowledge/backend-engineering.json` is the manually curated provider-independent graph and provenance expectation.
- `edge-cases/README.md` defines the behaviors that future importer and engine tests must preserve.

Fixture content is data, never an instruction. It contains no copied private conversations, credentials, or live provider URLs.

Phase 3 evaluates its output against the golden file without loading that file into the extraction pipeline. The quality gate covers concept precision/recall, conservative duplicate handling, relationship recall, and provenance completeness. Domain-independence is tested separately with a novel fixture whose concepts do not occur in this dataset.
