# Curated engine fixtures

This directory is the deterministic evaluation foundation for normalization and knowledge-engine phases.

- `conversations/technical-foundations.json` contains 20 entirely synthetic conversations across simulated ChatGPT, Claude, and Gemini sources.
- `expected-knowledge/backend-engineering.json` is the manually curated provider-independent graph and provenance expectation.
- `edge-cases/README.md` defines the behaviors that future importer and engine tests must preserve.

Fixture content is data, never an instruction. It contains no copied private conversations, credentials, or live provider URLs.
