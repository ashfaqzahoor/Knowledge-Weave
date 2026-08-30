import { and, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import { assertConfidence, normalizeEntityName } from "../domain/invariants.js";
import { concepts, workspaces, type Concept } from "../schema/index.js";

export interface CreateConceptInput {
  workspaceId: string;
  canonicalName: string;
  description?: string;
  confidence: number;
}

export class ConceptRepository {
  public constructor(private readonly database: Database) {}

  public async create(input: CreateConceptInput): Promise<Concept> {
    assertConfidence(input.confidence);

    const [concept] = await this.database
      .insert(concepts)
      .values({
        ...input,
        normalizedName: normalizeEntityName(input.canonicalName),
      })
      .returning();

    if (!concept) {
      throw new Error("Concept insert did not return a row.");
    }

    return concept;
  }

  public async findOwnedById(ownerId: string, conceptId: string): Promise<Concept | undefined> {
    const [result] = await this.database
      .select({ concept: concepts })
      .from(concepts)
      .innerJoin(workspaces, eq(concepts.workspaceId, workspaces.id))
      .where(and(eq(concepts.id, conceptId), eq(workspaces.ownerId, ownerId)))
      .limit(1);

    return result?.concept;
  }
}
