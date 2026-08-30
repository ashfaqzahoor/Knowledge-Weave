import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "./password.js";
import {
  createSessionToken,
  hashSessionToken,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
} from "./session.js";

describe("password security", () => {
  it("stores a salted hash and verifies only the matching password", async () => {
    const encoded = await hashPassword("correct horse battery staple");
    expect(encoded).not.toContain("correct horse battery staple");
    await expect(verifyPassword("correct horse battery staple", encoded)).resolves.toBe(true);
    await expect(verifyPassword("different password", encoded)).resolves.toBe(false);
  });
});

describe("session security", () => {
  it("uses an opaque token while storing only a deterministic hash", () => {
    const token = createSessionToken();
    const hash = hashSessionToken(token);
    expect(token).not.toBe(hash);
    expect(hash).toMatch(/^[a-f\d]{64}$/);
    const cookie = sessionCookie(token, false);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(readCookie(cookie, SESSION_COOKIE)).toBe(token);
  });
});
