import { describe, expect, it } from "vitest";

import { API_VERSION, APP_NAME } from "./index.js";

describe("shared constants", () => {
  it("exposes stable application identifiers", () => {
    expect(APP_NAME).toBe("Knowledge Weave");
    expect(API_VERSION).toBe("v1");
  });
});
