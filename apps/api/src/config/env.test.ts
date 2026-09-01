import { describe, expect, it } from "vitest";

import { parseEnvironment } from "./env.js";

describe("parseEnvironment", () => {
  it("applies safe development defaults", () => {
    const result = parseEnvironment({
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    });

    expect(result.API_PORT).toBe(3001);
    expect(result.NODE_ENV).toBe("development");
    expect(result.WEB_ORIGIN).toBe("http://localhost:5173");
    expect(result.REASONING_PROVIDER).toBe("disabled");
    expect(result.OLLAMA_BASE_URL).toBe("http://127.0.0.1:11434");
    expect(result.REASONING_MAX_AMBIGUOUS_CASES).toBe(8);
  });

  it("rejects an invalid port", () => {
    expect(() =>
      parseEnvironment({
        API_PORT: "70000",
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      }),
    ).toThrow();
  });

  it("validates optional local reasoning settings", () => {
    expect(() =>
      parseEnvironment({
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
        REASONING_PROVIDER: "ollama",
        REASONING_MAX_AMBIGUOUS_CASES: "26",
      }),
    ).toThrow();
  });
});
