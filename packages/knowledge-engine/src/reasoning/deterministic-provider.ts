import {
  askQuestionInputSchema,
  conceptComparisonInputSchema,
  relationshipClassificationInputSchema,
  type AskQuestionInput,
  type AskQuestionResult,
  type ConceptComparison,
  type ConceptComparisonInput,
  type ReasoningProvider,
  type RelationshipClassification,
  type RelationshipClassificationInput,
} from "./types.js";

function rounded(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

export class DisabledReasoningProvider implements ReasoningProvider {
  public readonly kind = "disabled" as const;

  public compareConcepts(input: ConceptComparisonInput): Promise<undefined> {
    void input;
    return Promise.resolve(undefined);
  }

  public classifyRelationship(input: RelationshipClassificationInput): Promise<undefined> {
    void input;
    return Promise.resolve(undefined);
  }

  public answerQuestion(input: AskQuestionInput): Promise<undefined> {
    void input;
    return Promise.resolve(undefined);
  }
}

export class DeterministicReasoningProvider implements ReasoningProvider {
  public readonly kind = "deterministic" as const;

  public compareConcepts(input: ConceptComparisonInput): Promise<ConceptComparison> {
    const parsed = conceptComparisonInputSchema.parse(input);
    const decisiveMatch = parsed.signals.some((signal) =>
      ["observed-acronym-expansion", "near-identical-name-tokens"].includes(signal),
    );
    const verdict =
      parsed.similarityScore >= 0.94 && decisiveMatch
        ? ("SAME" as const)
        : parsed.similarityScore >= 0.65
          ? ("RELATED" as const)
          : ("DISTINCT" as const);
    return Promise.resolve({
      verdict,
      confidence: rounded(
        verdict === "SAME"
          ? parsed.similarityScore
          : verdict === "RELATED"
            ? Math.max(0.5, parsed.similarityScore)
            : 1 - parsed.similarityScore,
      ),
      rationale:
        verdict === "SAME"
          ? "The deterministic identity signals support treating the names as the same concept."
          : verdict === "RELATED"
            ? "The names overlap, but deterministic evidence is insufficient for an automatic merge."
            : "The available deterministic signals do not support a concept match.",
    });
  }

  public classifyRelationship(
    input: RelationshipClassificationInput,
  ): Promise<RelationshipClassification> {
    const parsed = relationshipClassificationInputSchema.parse(input);
    const hasHierarchyCue = parsed.signals.includes("lexical-hierarchy-cue");
    const type =
      parsed.expectedType === "PART_OF" && hasHierarchyCue
        ? ("PART_OF" as const)
        : parsed.expectedType === "RELATED_TO"
          ? ("RELATED_TO" as const)
          : ("NONE" as const);
    return Promise.resolve({
      type,
      confidence: rounded(
        type === "NONE"
          ? Math.max(0.5, 1 - parsed.deterministicConfidence)
          : parsed.deterministicConfidence,
      ),
      rationale:
        type === "PART_OF"
          ? "A deterministic hierarchy cue supports the proposed parent relationship."
          : type === "RELATED_TO"
            ? "Shared source context supports a related-concept relationship."
            : "The deterministic evidence does not establish the proposed hierarchy.",
    });
  }

  public answerQuestion(input: AskQuestionInput): Promise<AskQuestionResult> {
    const parsed = askQuestionInputSchema.parse(input);
    const coveredConceptNames = parsed.concepts.map((c) => c.name);
    const conceptSummaries = parsed.concepts
      .map((c) => `${c.name}${c.description ? `: ${c.description}` : ""}`)
      .join("; ");
    const evidenceSnippets = parsed.evidence
      .slice(0, 3)
      .map((e) => `"${e.content.slice(0, 160).trim()}..."`)
      .join(" ");

    const answer =
      parsed.concepts.length === 0
        ? `No direct concepts or source discussions were found matching "${parsed.question}".`
        : `Based on your source conversations, your knowledge base covers ${coveredConceptNames.join(", ")}. ${conceptSummaries ? `Key details include: ${conceptSummaries}.` : ""} ${evidenceSnippets ? `Relevant source discussion: ${evidenceSnippets}` : ""}`.trim();

    const inferredGaps =
      parsed.concepts.length > 0 && parsed.concepts.some((c) => c.sourceCount <= 1)
        ? parsed.concepts
            .filter((c) => c.sourceCount <= 1)
            .slice(0, 3)
            .map((c) => ({
              topic: `${c.name} depth`,
              explanation: `${c.name} currently appears in a single source conversation. Consider exploring related edge cases and applications.`,
            }))
        : [];

    return Promise.resolve({
      answer,
      coveredConceptNames,
      inferredGaps,
    });
  }
}
