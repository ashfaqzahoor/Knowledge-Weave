import { ZodError } from "zod";

import { ImporterError } from "../core/errors.js";
import {
  fixtureCollectionSchema,
  fixtureConversationSchema,
  type FixtureCollection,
  type FixtureConversation,
} from "../core/schemas.js";
import type { NormalizedConversation, NormalizedMessage } from "../core/types.js";
import type { ConversationImporter, ImportInput } from "../index.js";
import { cleanMessageContent, cleanOptionalText } from "../normalization/clean-content.js";
import { hashConversation, hashMessage } from "../normalization/hash.js";
import { orderMessages } from "../normalization/order.js";

function invalidFixture(error: unknown): ImporterError {
  if (error instanceof ImporterError) {
    return error;
  }

  if (error instanceof ZodError) {
    return new ImporterError("FIXTURE_INVALID", "Fixture data does not match schema version 1.", {
      cause: error,
    });
  }

  return new ImporterError("FIXTURE_INVALID", "Fixture import failed.", { cause: error });
}

function normalizeConversation(conversation: FixtureConversation): NormalizedConversation {
  const title = cleanOptionalText(conversation.title);
  const orderedMessages = orderMessages(conversation.messages);
  const messages: NormalizedMessage[] = orderedMessages.map((message) => {
    const content = cleanMessageContent(message.content);

    return {
      ...(message.externalId === undefined ? {} : { externalId: message.externalId }),
      index: message.index,
      role: message.role,
      content,
      contentHash: hashMessage({
        provider: conversation.provider,
        conversationExternalId: conversation.id,
        role: message.role,
        index: message.index,
        content,
      }),
      ...(message.createdAt === undefined ? {} : { createdAt: message.createdAt }),
      metadata: { ...(message.metadata ?? {}) },
    };
  });

  return {
    provider: conversation.provider,
    externalId: conversation.id,
    ...(title === undefined ? {} : { title }),
    ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
    ...(conversation.createdAt === undefined ? {} : { createdAt: conversation.createdAt }),
    messages,
    conversationHash: hashConversation({
      provider: conversation.provider,
      externalId: conversation.id,
      ...(title === undefined ? {} : { title }),
      messages,
    }),
    metadata: {
      tags: [...conversation.tags],
      ...(conversation.continuationOf === undefined
        ? {}
        : { continuationOf: conversation.continuationOf }),
      ...(conversation.metadata ?? {}),
    },
  };
}

export class FixtureConversationImporter implements ConversationImporter<NormalizedConversation> {
  public canHandle(input: ImportInput): boolean {
    return input.kind === "fixture";
  }

  public import(input: ImportInput): Promise<NormalizedConversation> {
    try {
      if (!this.canHandle(input)) {
        throw new ImporterError("FIXTURE_INVALID", "Fixture importer only accepts fixture input.");
      }

      return Promise.resolve(normalizeConversation(fixtureConversationSchema.parse(input.value)));
    } catch (error) {
      return Promise.reject(invalidFixture(error));
    }
  }
}

export async function importFixtureCollection(value: unknown): Promise<NormalizedConversation[]> {
  let fixture: FixtureCollection;

  try {
    fixture = fixtureCollectionSchema.parse(value);
  } catch (error) {
    throw invalidFixture(error);
  }

  const importer = new FixtureConversationImporter();

  return Promise.all(
    fixture.conversations.map(async (conversation) => {
      const normalized = await importer.import({ kind: "fixture", value: conversation });

      return {
        ...normalized,
        metadata: {
          schemaVersion: fixture.schemaVersion,
          workspace: fixture.workspace,
          knowledgeSpace: fixture.knowledgeSpace,
          ...(fixture.metadata ?? {}),
          ...normalized.metadata,
        },
      };
    }),
  );
}
