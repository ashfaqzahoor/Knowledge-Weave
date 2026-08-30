import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

import * as schema from "./schema/index.js";

export type Database = PostgresJsDatabase<typeof schema>;

export interface DatabaseClient {
  db: Database;
  close(): Promise<void>;
}

export function createDatabaseClient(
  databaseUrl: string,
  options?: { maxConnections?: number },
): DatabaseClient {
  const connection: Sql = postgres(databaseUrl, {
    max: options?.maxConnections ?? 10,
    prepare: false,
  });

  return {
    db: drizzle(connection, { schema }),
    close: async () => connection.end(),
  };
}
