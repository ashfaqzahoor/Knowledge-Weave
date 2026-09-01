import { z } from "zod";

import {
  DeterministicReasoningProvider,
  DisabledReasoningProvider,
} from "./deterministic-provider.js";
import { OllamaReasoningProvider } from "./ollama-provider.js";
import { reasoningProviderKindSchema, type ReasoningProvider } from "./types.js";

const configurationSchema = z
  .object({
    mode: reasoningProviderKindSchema,
    ollamaBaseUrl: z.string().url(),
    ollamaModel: z.string().trim().min(1).max(160),
    ollamaTimeoutMs: z.number().int().min(500).max(60_000),
  })
  .strict();

export type ReasoningProviderConfiguration = z.infer<typeof configurationSchema>;

export function createReasoningProvider(
  configuration: ReasoningProviderConfiguration,
): ReasoningProvider {
  const parsed = configurationSchema.parse(configuration);
  if (parsed.mode === "disabled") return new DisabledReasoningProvider();
  if (parsed.mode === "deterministic") return new DeterministicReasoningProvider();
  return new OllamaReasoningProvider({
    baseUrl: parsed.ollamaBaseUrl,
    model: parsed.ollamaModel,
    timeoutMs: parsed.ollamaTimeoutMs,
  });
}
