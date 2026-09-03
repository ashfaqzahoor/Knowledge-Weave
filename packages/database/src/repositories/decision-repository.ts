import { and, desc, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  concepts,
  conversations,
  decisions,
  knowledgeSpaces,
  type NewDecision,
  workspaces,
} from "../schema/index.js";

export interface DecisionRecord {
  id: string;
  knowledgeSpaceId: string;
  conceptId?: string;
  conceptName?: string;
  title: string;
  rationale: string[];
  alternatives: string[];
  confidence: number;
  conversationId: string;
  conversationTitle?: string;
  provider?: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  messagePosition: number;
  status: string;
  createdAt: string;
}

export interface QueryDecisionsResult {
  query: string;
  answer: string;
  decisions: DecisionRecord[];
}

export class DecisionRepository {
  constructor(private readonly db: Database) {}

  private async assertSpaceAccess(ownerId: string, spaceId: string): Promise<void> {
    const rows = await this.db
      .select({ id: knowledgeSpaces.id })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, spaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);

    if (rows.length === 0) {
      throw new Error("Knowledge space not found or unauthorized");
    }
  }

  async insertDecisions(ownerId: string, items: readonly NewDecision[]): Promise<void> {
    if (items.length === 0) return;
    const spaceId = items[0]?.knowledgeSpaceId;
    if (!spaceId) return;

    await this.assertSpaceAccess(ownerId, spaceId);

    for (const item of items) {
      await this.db.insert(decisions).values(item).onConflictDoNothing();
    }
  }

  async listDecisions(ownerId: string, spaceId: string): Promise<DecisionRecord[]> {
    await this.assertSpaceAccess(ownerId, spaceId);

    const rows = await this.db
      .select({
        id: decisions.id,
        knowledgeSpaceId: decisions.knowledgeSpaceId,
        conceptId: decisions.conceptId,
        conceptName: concepts.canonicalName,
        title: decisions.title,
        rationale: decisions.rationale,
        alternatives: decisions.alternatives,
        confidence: decisions.confidence,
        conversationId: decisions.conversationId,
        conversationTitle: conversations.title,
        provider: conversations.provider,
        messagePosition: decisions.messagePosition,
        status: decisions.status,
        createdAt: decisions.createdAt,
      })
      .from(decisions)
      .innerJoin(knowledgeSpaces, eq(decisions.knowledgeSpaceId, knowledgeSpaces.id))
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .leftJoin(concepts, eq(decisions.conceptId, concepts.id))
      .innerJoin(conversations, eq(decisions.conversationId, conversations.id))
      .where(and(eq(decisions.knowledgeSpaceId, spaceId), eq(workspaces.ownerId, ownerId)))
      .orderBy(desc(decisions.createdAt));

    return rows.map((r) => ({
      id: r.id,
      knowledgeSpaceId: r.knowledgeSpaceId,
      ...(r.conceptId ? { conceptId: r.conceptId, conceptName: r.conceptName ?? undefined } : {}),
      title: r.title,
      rationale: r.rationale,
      alternatives: r.alternatives,
      confidence: r.confidence,
      conversationId: r.conversationId,
      ...(r.conversationTitle ? { conversationTitle: r.conversationTitle } : {}),
      ...(r.provider ? { provider: r.provider } : {}),
      messagePosition: r.messagePosition,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async queryDecisions(
    ownerId: string,
    input: { spaceId: string; query: string; limit?: number },
  ): Promise<QueryDecisionsResult> {
    const list = await this.listDecisions(ownerId, input.spaceId);
    const q = input.query.trim().toLowerCase();
    const queryTokens = q.split(/\s+/).filter((t) => t.length > 2);

    const scored = list.map((item) => {
      let score = 0;
      const fullText = `${item.title} ${item.rationale.join(" ")} ${item.alternatives.join(" ")} ${item.conceptName ?? ""}`.toLowerCase();
      for (const token of queryTokens) {
        if (fullText.includes(token)) score += 1;
      }
      return { item, score };
    });

    const matched = scored
      .filter((s) => (queryTokens.length > 0 ? s.score > 0 : true))
      .sort((a, b) => b.score - a.score)
      .slice(0, input.limit ?? 10)
      .map((s) => s.item);

    let answer = "";
    if (matched.length === 0) {
      answer = `No recorded decisions in this knowledge space matched "${input.query}".`;
    } else {
      const top = matched[0];
      if (top) {
        const altText =
          top.alternatives.length > 0 ? ` (over ${top.alternatives.join(", ")})` : "";
        const reasonsText =
          top.rationale.length > 0
            ? ` Reasons: ${top.rationale.slice(0, 3).join("; ")}.`
            : "";
        answer = `You decided to ${top.title}${altText}.${reasonsText}`;
      }
    }

    return {
      query: input.query,
      answer,
      decisions: matched,
    };
  }
}
