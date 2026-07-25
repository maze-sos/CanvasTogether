import * as jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { env } from "../env";
import { AuthService } from "./auth.service";

/**
 * Token-verification rules only — no database. The issue/refresh paths that
 * touch Postgres are covered by the e2e suite.
 */
describe("AuthService.verifyAccess", () => {
  const auth = new AuthService();

  const signAccess = (claims: object, options: jwt.SignOptions = {}) =>
    jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: "1h", ...options });

  it("accepts a well-formed access token", () => {
    const token = signAccess({ sub: "user-1", username: "ada", color: "#fff" });
    expect(auth.verifyAccess(token)).toEqual({
      sub: "user-1",
      username: "ada",
      color: "#fff",
    });
  });

  it("rejects a token signed with the wrong secret", () => {
    const token = jwt.sign({ sub: "user-1" }, "not-the-access-secret", {
      expiresIn: "1h",
    });
    expect(() => auth.verifyAccess(token)).toThrow();
  });

  it("rejects a refresh token even when it carries a valid subject", () => {
    // Defence in depth: the secrets differ, but if they were ever configured
    // the same, a 30-day refresh token must not pass as an access token.
    const token = signAccess({ sub: "user-1", type: "refresh" });
    expect(() => auth.verifyAccess(token)).toThrow();
  });

  it("rejects an expired token", () => {
    const token = signAccess({ sub: "user-1" }, { expiresIn: "-1s" });
    expect(() => auth.verifyAccess(token)).toThrow();
  });

  it("rejects a token with no subject", () => {
    const token = signAccess({ username: "ada" });
    expect(() => auth.verifyAccess(token)).toThrow();
  });

  it("rejects the `alg: none` forgery", () => {
    const header = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" }),
    ).toString("base64url");
    const body = Buffer.from(JSON.stringify({ sub: "user-1" })).toString(
      "base64url",
    );
    expect(() => auth.verifyAccess(`${header}.${body}.`)).toThrow();
  });
});

describe("environment", () => {
  it("keeps the access and refresh secrets distinct", () => {
    expect(env.JWT_ACCESS_SECRET).not.toBe(env.JWT_REFRESH_SECRET);
  });
});
