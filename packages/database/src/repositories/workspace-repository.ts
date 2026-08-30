import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  conceptSpaces,
  knowledgeSpaces,
  knowledgeSuggestions,
  workspaces,
  type KnowledgeSpace,
  type Workspace,
} from "../schema/index.js";

export interface CreateWorkspaceInput {
  ownerId: string;
  name: string;
  description?: string;
}

export interface CreateKnowledgeSpaceInput {
  workspaceId: string;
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

  public async listOwned(
    ownerId: string,
  ): Promise<(Workspace & { knowledgeSpaceCount: number })[]> {
    const owned = await this.database
      .select()
      .from(workspaces)
      .where(eq(workspaces.ownerId, ownerId))
      .orderBy(workspaces.createdAt);
    return Promise.all(
      owned.map(async (workspace) => {
        const [countRow] = await this.database
          .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
          .from(knowledgeSpaces)
          .where(eq(knowledgeSpaces.workspaceId, workspace.id));
        return { ...workspace, knowledgeSpaceCount: countRow?.count ?? 0 };
      }),
    );
  }

  public async createKnowledgeSpace(
    ownerId: string,
    input: CreateKnowledgeSpaceInput,
  ): Promise<KnowledgeSpace | undefined> {
    const workspace = await this.findOwnedById(ownerId, input.workspaceId);
    if (workspace === undefined) return undefined;
    const [space] = await this.database.insert(knowledgeSpaces).values(input).returning();
    return space;
  }

  public async listKnowledgeSpaces(
    ownerId: string,
    workspaceId: string,
  ): Promise<
    (KnowledgeSpace & { conceptCount: number; pendingSuggestionCount: number })[] | undefined
  > {
    const workspace = await this.findOwnedById(ownerId, workspaceId);
    if (workspace === undefined) return undefined;
    const spaces = await this.database
      .select()
      .from(knowledgeSpaces)
      .where(eq(knowledgeSpaces.workspaceId, workspaceId))
      .orderBy(knowledgeSpaces.createdAt);
    return Promise.all(
      spaces.map(async (space) => {
        const [[conceptCount], [suggestionCount]] = await Promise.all([
          this.database
            .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
            .from(conceptSpaces)
            .where(eq(conceptSpaces.knowledgeSpaceId, space.id)),
          this.database
            .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
            .from(knowledgeSuggestions)
            .where(
              and(
                eq(knowledgeSuggestions.knowledgeSpaceId, space.id),
                eq(knowledgeSuggestions.status, "PENDING"),
              ),
            ),
        ]);
        return {
          ...space,
          conceptCount: conceptCount?.count ?? 0,
          pendingSuggestionCount: suggestionCount?.count ?? 0,
        };
      }),
    );
  }
}
