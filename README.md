# Knowledge Weave

Knowledge Weave turns conversations from multiple AI providers into one evolving, structured, source-backed personal knowledge system. Conversations are evidence; provider names remain metadata; knowledge is modeled as a graph and can later be projected as a tree.

## Initial scope

This repository currently covers the repository foundation, domain model, normalized fixture-import pipeline, and deterministic knowledge engine V0. It contains a React application shell, a Fastify API with environment validation and structured logging, source-backed segmentation and concept processing, a Drizzle schema and migration, and PostgreSQL with pgvector for local development.

## Architecture

The application is a TypeScript modular monolith in a pnpm workspace:

- `apps/web`: React, React Router, TanStack Query, Vite, and Tailwind CSS.
- `apps/api`: Fastify HTTP entry point and application modules.
- `packages/database`: PostgreSQL schema, migrations, and repository boundary.
- `packages/importers`: provider-independent normalized contracts, deterministic hashing, and the local fixture adapter.
- `packages/knowledge-engine`: deterministic segmentation, extraction, conservative deduplication, relationships, hierarchy candidates, and golden evaluation.
- `packages/shared`: shared TypeScript contracts and constants.
- `packages/validation`: reusable runtime validation primitives.

See `docs/architecture.md` for the dependency rules and architectural decisions.

## Requirements

- Node.js 22 or newer
- pnpm 10
- Docker with Docker Compose

## Setup

1. Copy `.env.example` to `.env` and adjust values if needed.
2. Install dependencies with `pnpm install`.
3. Start PostgreSQL with `docker compose up -d`.
4. Start the web and API applications with `pnpm dev`.

The web application runs at `http://localhost:5173`. The API runs at `http://localhost:3001`, and its health endpoint is `GET /health`.

The default web development command rebuilds on source changes and serves the current bundle, which is reliable in restricted Windows environments. On an unrestricted machine, `pnpm --filter @conversation-knowledge/web dev:hot` enables Vite HMR.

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

Conversation contents, credentials, and tokens must never be logged. Local environment files, databases, build output, dependencies, logs, credentials, and secrets are excluded by `.gitignore`. See `docs/security.md` for the evolving threat model.

## Known limitations

- Authentication routes, persisted import jobs, provider adapters, embeddings, accepted knowledge persistence, and review workflows are not implemented yet.
- Repository integration tests require a running PostgreSQL service; pure domain invariants run without Docker.
- Provider web scraping is intentionally deferred; Phase 2 imports validated local JSON fixtures only.
- No paid AI service is required or configured.
- Deployment is intentionally not configured; development and Git commits remain local.
