import type { ReasoningProvider } from "../reasoning/types.js";

export interface RetrievedConceptCandidate {
  id: string;
  canonicalName: string;
  description: string | null;
  confidence: number;
  sourceCount: number;
  parents?: string[];
  related?: string[];
}

export interface RetrievedMessageCandidate {
  id: string;
  conversationId: string;
  conversationTitle: string | null;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  position: number;
  content: string;
  sourceUrl: string | null;
}

export interface SynthesizeAnswerInput {
  question: string;
  concepts: readonly RetrievedConceptCandidate[];
  messages: readonly RetrievedMessageCandidate[];
  reasoningProvider?: ReasoningProvider;
}

export interface SynthesizedKnowledgeAnswer {
  question: string;
  answer: string;
  mode: "deterministic" | "reasoning";
  coveredConcepts: {
    id: string;
    name: string;
    description?: string;
    sourceCount: number;
  }[];
  sources: {
    conversationId: string;
    conversationTitle?: string;
    provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
    position: number;
    excerpt: string;
    sourceUrl?: string;
  }[];
  evidenceQuotes: {
    quote: string;
    conceptName?: string;
    conversationId: string;
    conversationTitle?: string;
    position: number;
  }[];
  gaps: {
    topic: string;
    explanation: string;
  }[];
}

function truncate(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

function extractSentences(text: string): string[] {
  return text
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15 && s.length <= 260);
}

export async function synthesizeKnowledgeAnswer(
  input: SynthesizeAnswerInput,
): Promise<SynthesizedKnowledgeAnswer> {
  const cleanQuestion = input.question.trim();

  // Deduplicate and map covered concepts
  const coveredConcepts = input.concepts.slice(0, 10).map((c) => ({
    id: c.id,
    name: c.canonicalName,
    ...(c.description === null || c.description.trim() === ""
      ? {}
      : { description: c.description.trim() }),
    sourceCount: c.sourceCount,
  }));

  // Deduplicate and format sources
  const seenSources = new Set<string>();
  const sources: SynthesizedKnowledgeAnswer["sources"] = [];
  for (const message of input.messages) {
    const key = `${message.conversationId}:${message.position}`;
    if (seenSources.has(key)) continue;
    seenSources.add(key);
    sources.push({
      conversationId: message.conversationId,
      ...(message.conversationTitle === null
        ? {}
        : { conversationTitle: message.conversationTitle }),
      provider: message.provider,
      position: message.position,
      excerpt: truncate(message.content, 240),
      ...(message.sourceUrl === null ? {} : { sourceUrl: message.sourceUrl }),
    });
    if (sources.length >= 8) break;
  }

  // Extract key evidence quotes
  const evidenceQuotes: SynthesizedKnowledgeAnswer["evidenceQuotes"] = [];
  for (const msg of input.messages.slice(0, 5)) {
    const sentences = extractSentences(msg.content);
    const bestSentence = sentences[0];
    if (bestSentence !== undefined) {
      const matchedConcept = coveredConcepts.find((c) =>
        msg.content.toLowerCase().includes(c.name.toLowerCase()),
      );
      evidenceQuotes.push({
        quote: bestSentence,
        ...(matchedConcept ? { conceptName: matchedConcept.name } : {}),
        conversationId: msg.conversationId,
        ...(msg.conversationTitle === null ? {} : { conversationTitle: msg.conversationTitle }),
        position: msg.position,
      });
    }
  }

  // Detect potential gaps (concepts with single source or limited depth)
  const gaps: SynthesizedKnowledgeAnswer["gaps"] = [];
  const singleSourceConcepts = coveredConcepts.filter((c) => c.sourceCount <= 1);
  for (const single of singleSourceConcepts.slice(0, 4)) {
    gaps.push({
      topic: `${single.name} depth`,
      explanation: `"${single.name}" only appears in 1 source conversation. Additional source discussions would improve confidence and nuance.`,
    });
  }

  // Try reasoning provider if available
  if (input.reasoningProvider?.answerQuestion !== undefined) {
    try {
      const reasoningResult = await input.reasoningProvider.answerQuestion({
        question: cleanQuestion,
        concepts: coveredConcepts.map((c) => ({
          id: c.id,
          name: c.name,
          ...(c.description === undefined ? {} : { description: c.description }),
          sourceCount: c.sourceCount,
        })),
        evidence: input.messages.slice(0, 8).map((m) => ({
          ...(m.conversationTitle === null ? {} : { conversationTitle: m.conversationTitle }),
          content: truncate(m.content, 600),
          position: m.position,
        })),
      });

      if (reasoningResult !== undefined && reasoningResult.answer.trim().length > 0) {
        // Merge any additional gaps inferred by the model
        const mergedGaps = [...gaps];
        for (const modelGap of reasoningResult.inferredGaps) {
          if (!mergedGaps.some((g) => g.topic.toLowerCase() === modelGap.topic.toLowerCase())) {
            mergedGaps.push(modelGap);
          }
        }
        return {
          question: cleanQuestion,
          answer: reasoningResult.answer.trim(),
          mode: "reasoning",
          coveredConcepts,
          sources,
          evidenceQuotes,
          gaps: mergedGaps,
        };
      }
    } catch {
      // Fall through to deterministic synthesis on provider error
    }
  }

  // Deterministic knowledge synthesis fallback
  let answer: string;
  if (coveredConcepts.length === 0 && input.messages.length === 0) {
    answer = `No concepts or source messages were found in your knowledge base matching "${cleanQuestion}". You can import conversations on this subject or try different keywords.`;
  } else if (coveredConcepts.length > 0) {
    const conceptNames = coveredConcepts.map((c) => c.name).join(", ");
    const details = coveredConcepts
      .filter((c) => c.description)
      .map((c) => `${c.name}: ${c.description}`)
      .slice(0, 3)
      .join(" ");

    const quoteSummary =
      evidenceQuotes.length > 0
        ? ` Key evidence from your conversations: ${evidenceQuotes
            .map((q) => `"${q.quote}"`)
            .slice(0, 2)
            .join(" ")}`
        : "";

    answer = `Based on your source conversations, your knowledge base covers ${conceptNames}.${details ? ` ${details}` : ""}${quoteSummary}`;
  } else {
    // Only message matches
    const firstQuote = evidenceQuotes[0]?.quote ?? truncate(input.messages[0]?.content ?? "", 200);
    answer = `Your knowledge base contains discussions mentioning this topic in source conversations: "${firstQuote}".`;
  }

  return {
    question: cleanQuestion,
    answer: answer.trim(),
    mode: "deterministic",
    coveredConcepts,
    sources,
    evidenceQuotes,
    gaps,
  };
}
