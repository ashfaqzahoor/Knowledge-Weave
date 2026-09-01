import { describe, expect, it, vi } from "vitest";

import { OllamaReasoningProvider, ReasoningProviderError } from "./ollama-provider.js";

const comparisonInput = {
  left: { id: "left", name: "Session token", aliases: ["Access token"] },
  right: { id: "right", name: "Signed token", aliases: [] },
  similarityScore: 0.78,
  signals: ["overlapping-name-tokens"],
};

describe("OllamaReasoningProvider", () => {
  it("sends a non-streaming schema request to the local chat endpoint", async () => {
    let requestedUrl: RequestInfo | URL | undefined;
    let requestedInit: RequestInit | undefined;
    const fetchImplementation = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = input;
      requestedInit = init;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                verdict: "RELATED",
                confidence: 0.82,
                rationale: "The records overlap but do not establish identity.",
              }),
            },
          }),
          { status: 200 },
        ),
      );
    });
    const provider = new OllamaReasoningProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "local-test-model",
      timeoutMs: 1_000,
      fetchImplementation,
    });

    await expect(provider.compareConcepts(comparisonInput)).resolves.toMatchObject({
      verdict: "RELATED",
      confidence: 0.82,
    });
    expect(requestedUrl).toEqual(new URL("http://127.0.0.1:11434/api/chat"));
    if (typeof requestedInit?.body !== "string") throw new Error("Expected a JSON request body.");
    const body = JSON.parse(requestedInit.body) as {
      stream: boolean;
      format: { additionalProperties: boolean };
      messages: { content: string }[];
    };
    expect(body.stream).toBe(false);
    expect(body.format.additionalProperties).toBe(false);
    expect(body.messages[1]?.content).toContain('"name":"Session token"');
    expect(requestedInit.redirect).toBe("error");
  });

  it("rejects malformed structured output", async () => {
    const provider = new OllamaReasoningProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "local-test-model",
      timeoutMs: 1_000,
      fetchImplementation: () =>
        Promise.resolve(
          new Response(JSON.stringify({ message: { content: '{"verdict":"SAME"}' } })),
        ),
    });

    await expect(provider.compareConcepts(comparisonInput)).rejects.toMatchObject({
      code: "OLLAMA_RESPONSE_INVALID",
    });
  });

  it("refuses non-loopback Ollama endpoints", () => {
    expect(
      () =>
        new OllamaReasoningProvider({
          baseUrl: "http://example.com:11434",
          model: "local-test-model",
          timeoutMs: 1_000,
        }),
    ).toThrowError(ReasoningProviderError);
  });
});
