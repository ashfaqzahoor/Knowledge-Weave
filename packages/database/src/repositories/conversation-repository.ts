import { and, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import { assertMessagePosition } from "../domain/invariants.js";
import {
  conversations,
  messages,
  workspaces,
  type Conversation,
  type Message,
} from "../schema/index.js";

export interface AppendMessageInput {
  conversationId: string;
  position: number;
  role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
  content: string;
  contentHash: string;
  externalId?: string;
  providerCreatedAt?: Date;
  metadata?: Record<string, unknown>;
}

export class ConversationRepository {
  public constructor(private readonly database: Database) {}

  public async findOwnedById(
    ownerId: string,
    conversationId: string,
  ): Promise<Conversation | undefined> {
    const [result] = await this.database
      .select({ conversation: conversations })
      .from(conversations)
      .innerJoin(workspaces, eq(conversations.workspaceId, workspaces.id))
      .where(and(eq(conversations.id, conversationId), eq(workspaces.ownerId, ownerId)))
      .limit(1);

    return result?.conversation;
  }

  public async appendMessage(input: AppendMessageInput): Promise<Message> {
    assertMessagePosition(input.position);

    return this.database.transaction(async (transaction) => {
      const [message] = await transaction.insert(messages).values(input).returning();

      if (!message) {
        throw new Error("Message insert did not return a row.");
      }

      await transaction
        .update(conversations)
        .set({
          lastMessagePosition: input.position,
          messageCount: input.position + 1,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, input.conversationId));

      return message;
    });
  }
}
