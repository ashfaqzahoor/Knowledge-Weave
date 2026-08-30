import { and, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import { workspaces, type Workspace } from "../schema/index.js";

export interface CreateWorkspaceInput {
  ownerId: string;
  name: string;
  description?: string;
}

export class WorkspaceRepository {
  public constructor(private readonly database: Database) {}

  public async create(input: CreateWorkspaceInput): Promise<Workspace> {
    const [workspace] = await this.database.insert(workspaces).values(input).returning();

    if (!workspace) {
      throw new Error("Workspace insert did not return a row.");
    }

    return workspace;
  }

  public async findOwnedById(ownerId: string, workspaceId: string): Promise<Workspace | undefined> {
    const [workspace] = await this.database
      .select()
      .from(workspaces)
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);

    return workspace;
  }
}
