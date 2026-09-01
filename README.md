# Knowledge Weave

Knowledge Weave turns conversations from multiple AI providers into one evolving, structured, source-backed personal knowledge system. Conversations are evidence; provider names remain metadata; knowledge is modeled as a graph and can later be projected as a tree.

## Initial scope

This repository currently covers the repository foundation, domain model, normalized fixture, incremental file-import and ChatGPT/Claude/Gemini shared-link pipelines, deterministic knowledge engine V0, optional local reasoning enhancement, local semantic retrieval, the Knowledge Inbox review layer, and the core web application. It contains secure local accounts, owned workspaces and knowledge spaces, public ChatGPT, Claude, and Gemini link imports, JSON/Markdown/TXT imports, a data-driven knowledge tree, source-backed concept details, review actions, notes, tasks, and hybrid full-text/semantic search.

## Architecture

The application is a TypeScript modular monolith in a pnpm workspace:

- `apps/web`: React, React Router, TanStack Query, Vite, and Tailwind CSS.
- `apps/api`: Fastify HTTP entry point and application modules.
- `packages/database`: PostgreSQL schema, migrations, and repository boundary.
- `packages/importers`: provider-independent normalized contracts, deterministic hashing, local file adapters, and isolated ChatGPT, Claude, and Gemini shared-link adapters.
- `packages/knowledge-engine`: deterministic segmentation, extraction, conservative deduplication, relationships, hierarchy candidates, local embeddings/retrieval, confidence policy, optional reasoning providers, suggestions, and golden evaluation.
- `packages/shared`: shared TypeScript contracts and constants.
- `packages/validation`: reusable runtime validation primitives.

See `docs/architecture.md` for the dependency rules and architectural decisions.

## Requirements

- Node.js 22 or newer
- pnpm 10
- Docker with Docker Compose
- Ollama is optional and required only when `REASONING_PROVIDER=ollama`

## Setup

1. Copy `.env.example` to `.env` and adjust values if needed.
2. Install dependencies with `pnpm install`.
3. Start PostgreSQL with `docker compose up -d`.
4. Apply committed database migrations with `pnpm db:migrate`.
5. Start the web and API applications with `pnpm dev`.

The API and migration scripts load the repository-root `.env` automatically. Keep that file local; it is ignored by Git.

The web application runs at `http://localhost:5173`. The API runs at `http://localhost:3001`, and its health endpoint is `GET /health`.

The default web development command rebuilds on source changes and serves the current bundle, which is reliable in restricted Windows environments. On an unrestricted machine, `pnpm --filter @conversation-knowledge/web dev:hot` enables Vite HMR.

Open the application to begin in a temporary guest workspace—no account is required. Guest imports, generated knowledge, reviews, notes, tasks, and search results exist only in the current browser tab and are cleared by refresh or closure. Sign in or create an account before doing work you need to keep; authenticated workspaces continue to use PostgreSQL persistence.

The Import page accepts a public ChatGPT, Claude, or Gemini shared link or a local file. Links and files are limited to 2 MB of response/content data. JSON must use the documented version 1 fixture conversation or collection shape. Markdown and TXT recognize `User:`, `Assistant:`, `System:`, and `Tool:` blocks; unlabelled text is retained as one inert source message.

Re-importing a provider conversation or JSON conversation with the same provider and external ID compares message positions and content hashes. Only new or edited messages are embedded and analyzed; unchanged messages are retained, removed-message evidence is invalidated, and the Import page reports each count. Plain Markdown and TXT have no stable external conversation ID, so changed file contents intentionally form a new source conversation.

Search can combine PostgreSQL full-text ranking with the local 384-dimensional embedding model. It finds concepts, individual messages, and conversations within the current knowledge space or the whole owned workspace, supports provider and source-conversation filters, and links every result to its concept or original message context.

## Optional local reasoning

The default `REASONING_PROVIDER=disabled` keeps imports fully deterministic and makes no model requests. `REASONING_PROVIDER=deterministic` exercises the same reasoning-provider boundary without a model. To enhance only ambiguous merge, hierarchy, and relationship review cases with Ollama:

```text
ollama pull qwen2.5:3b
```

Then set `REASONING_PROVIDER=ollama` in `.env` and keep `OLLAMA_BASE_URL` on a loopback address. The configured model, timeout, and maximum ambiguous cases are controlled by the other `OLLAMA_*` and `REASONING_*` values in `.env.example`. Ollama output is schema-validated and stored only as supporting evidence on suggestions that still require human review.

## Quality commands

```text
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Database commands

PostgreSQL uses the `pgvector/pgvector:pg17` image and stores its data in a named Docker volume.

```text
pnpm db:check      # validate migration history
pnpm db:generate   # generate SQL after a reviewed schema change
pnpm db:migrate    # apply committed migrations to DATABASE_URL
```

Never use schema push against a shared or production database; migrations are the source of truth.

## Privacy and security

Conversation contents, credentials, and tokens must never be logged. Local environment files, databases and dumps, dependencies, build/test output, reports, caches, logs, credentials, secrets, and common editor/OS artifacts are excluded by `.gitignore`. See `docs/security.md` for the evolving threat model.

## Known limitations

- Password recovery, account deletion, ZIP imports, and import-job history UI are not implemented yet.
- Repository integration tests require an isolated migrated PostgreSQL database through `TEST_DATABASE_URL`; pure domain and schema tests run without Docker.
- ChatGPT, Claude, and Gemini shared links use isolated, fixture-tested public-share response parsers. Their provider response formats are undocumented and may require adapter updates if they change. Claude attachments and Gemini media artifacts are not imported; upload an exported conversation file when their text is required. Gemini pages that expose only a client shell return a file-upload fallback instead of launching browser automation.
- Graph View is intentionally deferred; the web app currently projects accepted `PART_OF` relationships as a navigable tree.
- Search uses PostgreSQL's language-neutral `simple` text configuration and deterministic local embeddings. Typo correction, language-specific stemming, and cross-workspace search are not included.
- Ollama integration is optional, local-only, and fail-open: if it is unavailable or returns invalid structured output, the original deterministic review suggestion is retained and marked as not enhanced.
- No paid AI service is required or configured.
- Deployment is intentionally not configured; development and Git commits remain local.
