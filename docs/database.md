# Database

PostgreSQL 17 with pgvector is the persistence target. Docker Compose provides the local database and a named volume.

The Phase 1 schema will define UUID identifiers, consistent timestamps, ownership relationships, provenance, typed graph edges, revision history, soft archival for knowledge entities, and indexes for common ownership and traversal paths.

Secrets are read from `DATABASE_URL`; credentials are never embedded in application code or committed environment files.
