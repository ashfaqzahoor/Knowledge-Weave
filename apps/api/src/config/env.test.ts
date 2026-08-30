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
  });

  it("rejects an invalid port", () => {
    expect(() =>
      parseEnvironment({
        API_PORT: "70000",
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      }),
    ).toThrow();
  });
});
