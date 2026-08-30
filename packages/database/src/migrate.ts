import { migrate } from "drizzle-orm/postgres-js/migrator";

import { createDatabaseClient } from "./client.js";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to run migrations.");
}

const client = createDatabaseClient(databaseUrl, { maxConnections: 1 });

try {
  await migrate(client.db, { migrationsFolder: "./migrations" });
} finally {
  await client.close();
}
