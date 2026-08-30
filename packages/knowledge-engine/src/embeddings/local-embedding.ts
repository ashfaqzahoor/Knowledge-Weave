import { createHash } from "node:crypto";

import { tokenize } from "../text/terms.js";
import type { LocalEmbedding } from "../types.js";

export const LOCAL_EMBEDDING_MODEL = "local-feature-hash-v1";
export const LOCAL_EMBEDDING_DIMENSIONS = 384;

interface WeightedFeature {
  value: string;
  weight: number;
}

function featuresFor(text: string): WeightedFeature[] {
  const tokens = tokenize(text);
  const features: WeightedFeature[] = tokens.map((token) => ({
    value: `token:${token}`,
    weight: 1,
  }));

  for (let index = 0; index < tokens.length - 1; index += 1) {
    features.push({
      value: `bigram:${tokens[index]}:${tokens[index + 1]}`,
      weight: 0.8,
    });
  }

  for (const token of tokens) {
    const bounded = `^${token}$`;
    for (let index = 0; index < bounded.length - 2; index += 1) {
      features.push({ value: `char:${bounded.slice(index, index + 3)}`, weight: 0.35 });
    }
  }

  return features;
}

function addFeature(vector: number[], feature: WeightedFeature): void {
  const digest = createHash("sha256").update(feature.value).digest();
  const bucket = digest.readUInt32BE(0) % vector.length;
  const sign = (digest[4] ?? 0) % 2 === 0 ? 1 : -1;
  vector[bucket] = (vector[bucket] ?? 0) + sign * feature.weight;
}

function normalize(vector: readonly number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return magnitude === 0 ? vector.map(() => 0) : vector.map((value) => value / magnitude);
}

export function embedText(text: string): LocalEmbedding {
  const vector = Array.from<number>({ length: LOCAL_EMBEDDING_DIMENSIONS }).fill(0);
  for (const feature of featuresFor(text)) {
    addFeature(vector, feature);
  }

  return {
    model: LOCAL_EMBEDDING_MODEL,
    dimensions: LOCAL_EMBEDDING_DIMENSIONS,
    contentHash: createHash("sha256").update(text.normalize("NFKC")).digest("hex"),
    vector: normalize(vector),
  };
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) {
    throw new Error(`Embedding dimensions differ: ${left.length} and ${right.length}.`);
  }

  let dotProduct = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index] ?? 0;
    const rightValue = right[index] ?? 0;
    dotProduct += leftValue * rightValue;
    leftMagnitude += leftValue * leftValue;
    rightMagnitude += rightValue * rightValue;
  }

  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
  return denominator === 0 ? 0 : Math.max(-1, Math.min(1, dotProduct / denominator));
}
