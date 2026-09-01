import { and, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import { DomainInvariantError } from "../domain/invariants.js";
import { conflicts, knowledgeSpaces, revisions, workspaces } from "../schema/index.js";

export class ClaimConflictService {
  public constructor(private readonly database: Database) {}

  public async review(input: {
    ownerId: string;
    userId: string;
    conflictId: string;
    decision: "RESOLVED" | "DISMISSED";
    reason?: string;
  }): Promise<{ id: string; status: "RESOLVED" | "DISMISSED" }> {
    if (input.ownerId !== input.userId) {
      throw new DomainInvariantError(
        "CONFLICT_REVIEWER_UNAUTHORIZED",
        "Only the workspace owner can review conflicts.",
      );
    }
    return this.database.transaction(async (transaction) => {
      const [owned] = await transaction
        .select({ conflict: conflicts, workspaceId: workspaces.id })
        .from(conflicts)
        .innerJoin(knowledgeSpaces, eq(conflicts.knowledgeSpaceId, knowledgeSpaces.id))
        .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
        .where(and(eq(conflicts.id, input.conflictId), eq(workspaces.ownerId, input.ownerId)))
        .for("update")
        .limit(1);
      if (owned === undefined)
        throw new DomainInvariantError("CONFLICT_NOT_FOUND", "Potential conflict not found.");
      if (owned.conflict.status !== "OPEN")
        throw new DomainInvariantError(
          "CONFLICT_ALREADY_REVIEWED",
          "This potential conflict was already reviewed.",
        );
      const now = new Date();
      const [reviewed] = await transaction
        .update(conflicts)
        .set({
          status: input.decision,
          resolution: input.reason,
          resolvedByUserId: input.userId,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(eq(conflicts.id, input.conflictId))
        .returning();
      if (reviewed === undefined) throw new Error("Conflict review did not return a row.");
      await transaction
        .insert(revisions)
        .values({
          workspaceId: owned.workspaceId,
          actorType: "USER",
          actorUserId: input.userId,
          entityType: "Conflict",
          entityId: reviewed.id,
          action: "UPDATED",
          previousValue: { status: "OPEN" },
          currentValue: { status: reviewed.status, resolution: reviewed.resolution },
          reason:
            input.reason ??
            "User reviewed a potential contradiction; no truth determination was made.",
        });
      return { id: reviewed.id, status: input.decision };
    });
  }
}
