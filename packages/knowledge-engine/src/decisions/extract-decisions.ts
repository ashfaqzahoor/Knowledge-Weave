export interface ExtractedDecision {
  title: string;
  rationale: string[];
  alternatives: string[];
  confidence: number;
  messagePosition: number;
  conceptId?: string;
  conceptName?: string;
}

export interface ExtractDecisionsInput {
  conversationId: string;
  conversationTitle?: string;
  messages: readonly {
    index: number;
    role: string;
    content: string;
  }[];
  knownConcepts?: readonly { id: string; name: string }[];
}

const DECISION_PATTERNS = [
  /(?:we|i)?\s*(?:have\s+)?decided\s+to\s+([^.,;\n]+)/iu,
  /(?:we|i)?\s*(?:have\s+)?chosen\s+to\s+([^.,;\n]+)/iu,
  /(?:we|i)?\s*(?:have\s+)?chosen\s+([a-z0-9_ -]+)\s+(?:instead\s+of|over|rather\s+than)\s+([a-z0-9_ -]+)/iu,
  /(?:we|i)?\s*(?:are\s+)?going\s+with\s+([a-z0-9_ -]+(?:\s+for\s+[^.,;\n]+)?)/iu,
  /(?:opted\s+for|selected)\s+([a-z0-9_ -]+)\s+(?:instead\s+of|over|rather\s+than)\s+([a-z0-9_ -]+)/iu,
  /decision:\s*([^.\n]+)/iu,
  /recommend(?:ed)?\s+using\s+([a-z0-9_ -]+)\s+(?:instead\s+of|over)\s+([a-z0-9_ -]+)/iu,
  /use\s+([a-z0-9_ -]+)\s+as\s+(?:the\s+)?(?:source\s+of\s+truth|primary|default)/iu,
];

const ALTERNATIVE_PATTERNS = [
  /\binstead\s+of\s+([a-z0-9_ -]+)/giu,
  /\bover\s+([a-z0-9_ -]+)/giu,
  /\brather\s+than\s+([a-z0-9_ -]+)/giu,
  /\balternatives?(?:\s+considered)?:\s*([^\n]+)/giu,
  /\bconsidered\s+([a-z0-9_ -]+)/giu,
];

const RATIONALE_INDICATORS = [
  /\bbecause\s+([^.,\n]+)/giu,
  /\bdue\s+to\s+([^.,\n]+)/giu,
  /\breasons?:\s*([^\n]+)/giu,
  /\badvantages?:\s*([^\n]+)/giu,
  /\btrade-offs?:\s*([^\n]+)/giu,
  /\bin\s+order\s+to\s+([^.,\n]+)/giu,
];

function cleanPhrase(text: string): string {
  return text
    .trim()
    .replace(/^[-*•\s]+/, "")
    .replace(/[.,;:]+$/, "")
    .replace(/\s+/g, " ");
}

function extractBullets(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const bullets: string[] = [];
  for (const line of lines) {
    const match = /^\s*(?:[-*•]|\d+\.)\s+(.+)$/.exec(line);
    if (match?.[1]) {
      const cleaned = cleanPhrase(match[1]);
      if (cleaned.length >= 5 && cleaned.length <= 250) {
        bullets.push(cleaned);
      }
    }
  }
  return bullets;
}

export function extractDecisions(input: ExtractDecisionsInput): ExtractedDecision[] {
  const decisions: ExtractedDecision[] = [];
  const seenTitles = new Set<string>();

  for (const message of input.messages) {
    const content = message.content;
    if (content.length < 15) continue;

    for (const pattern of DECISION_PATTERNS) {
      const match = pattern.exec(content);
      if (!match) continue;

      const alternatives: string[] = [];
      let rawTitle = "";

      if (match[1] && match[2]) {
        rawTitle = `Use ${cleanPhrase(match[1])}`;
        const alt = cleanPhrase(match[2]);
        if (alt && !alternatives.includes(alt)) alternatives.push(alt);
      } else if (match[1]) {
        const textMatch = cleanPhrase(match[1]);
        const instead = /^(.+?)\s+(?:instead\s+of|over|rather\s+than)\s+(.+)$/i.exec(textMatch);
        if (instead && instead[1] && instead[2]) {
          rawTitle = cleanPhrase(instead[1]);
          const altWords = cleanPhrase(instead[2]).split(/\s+(?:as|for|in)\s+/i);
          const firstAlt = cleanPhrase(altWords[0] ?? instead[2]);
          if (firstAlt && !alternatives.includes(firstAlt)) alternatives.push(firstAlt);
        } else {
          rawTitle = textMatch;
        }
      } else {
        continue;
      }

      // Standardize title format
      let formattedTitle = rawTitle;
      if (!/^(use|choose|adopt|implement|go with|switch to|decision:)/i.test(formattedTitle)) {
        formattedTitle = `Use ${formattedTitle}`;
      }
      formattedTitle = formattedTitle.charAt(0).toUpperCase() + formattedTitle.slice(1);

      const normalizedTitle = formattedTitle.toLowerCase();
      if (seenTitles.has(normalizedTitle)) continue;
      seenTitles.add(normalizedTitle);

      for (const altPattern of ALTERNATIVE_PATTERNS) {
        const altMatches = content.matchAll(altPattern);
        for (const m of altMatches) {
          const rawCandidate = cleanPhrase(m[1] ?? "");
          const candidate = cleanPhrase(
            rawCandidate.split(/\s+(?:as|for|in|due|because)\s+/i)[0] ?? rawCandidate,
          );
          if (
            candidate &&
            candidate.length >= 2 &&
            candidate.length <= 40 &&
            !alternatives.includes(candidate) &&
            !formattedTitle.toLowerCase().includes(candidate.toLowerCase())
          ) {
            alternatives.push(candidate);
          }
        }
      }

      // Extract rationale (bullet points or reasons)
      const bullets = extractBullets(content);
      const rationale: string[] = [...bullets];

      if (rationale.length === 0) {
        for (const ratPattern of RATIONALE_INDICATORS) {
          const ratMatches = content.matchAll(ratPattern);
          for (const rm of ratMatches) {
            const reason = cleanPhrase(rm[1] ?? "");
            if (reason && reason.length >= 8 && !rationale.includes(reason)) {
              rationale.push(reason);
            }
          }
        }
      }

      // If still no rationale, extract the surrounding sentence
      if (rationale.length === 0) {
        const sentences = content.split(/(?<=[.?!])\s+/);
        const matchedSentence = sentences.find((s) => s.includes(match[0]));
        if (matchedSentence) {
          rationale.push(cleanPhrase(matchedSentence));
        }
      }

      // Match known concept
      let matchedConceptId: string | undefined;
      let matchedConceptName: string | undefined;
      if (input.knownConcepts && input.knownConcepts.length > 0) {
        const lowerTitle = formattedTitle.toLowerCase();
        for (const concept of input.knownConcepts) {
          if (lowerTitle.includes(concept.name.toLowerCase())) {
            matchedConceptId = concept.id;
            matchedConceptName = concept.name;
            break;
          }
        }
      }

      decisions.push({
        title: formattedTitle,
        rationale: rationale.slice(0, 8),
        alternatives: alternatives.slice(0, 5),
        confidence: 0.88,
        messagePosition: message.index,
        ...(matchedConceptId ? { conceptId: matchedConceptId, conceptName: matchedConceptName } : {}),
      });

      break; // Only one decision per message pattern
    }
  }

  return decisions;
}
