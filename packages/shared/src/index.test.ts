import { describe, expect, it } from "vitest";
import { textDiff, usernameSchema, validateUpload } from "./index";

describe("usernameSchema", () => {
  it("accepts normal names", () => {
    expect(usernameSchema.safeParse("Ada Lovelace").success).toBe(true);
    expect(usernameSchema.safeParse("dev_01").success).toBe(true);
  });
  it("rejects garbage", () => {
    expect(usernameSchema.safeParse("a").success).toBe(false);
    expect(usernameSchema.safeParse("<script>").success).toBe(false);
    expect(usernameSchema.safeParse("x".repeat(30)).success).toBe(false);
  });
});

describe("validateUpload", () => {
  it("accepts allowed image", () => {
    expect(
      validateUpload({
        roomSlug: "r",
        kind: "image",
        mime: "image/png",
        size: 1000,
      }),
    ).toBeNull();
  });
  it("rejects wrong mime and oversize", () => {
    expect(
      validateUpload({
        roomSlug: "r",
        kind: "image",
        mime: "image/svg+xml",
        size: 10,
      }),
    ).toContain("Unsupported");
    expect(
      validateUpload({
        roomSlug: "r",
        kind: "audio",
        mime: "audio/webm",
        size: 99e6,
      }),
    ).toContain("too large");
  });
});

describe("textDiff", () => {
  it("returns null for identical strings", () => {
    expect(textDiff("abc", "abc")).toBeNull();
  });
  it("computes insert", () => {
    expect(textDiff("hello world", "hello brave world")).toEqual({
      index: 6,
      remove: 0,
      insert: "brave ",
    });
  });
  it("computes delete", () => {
    expect(textDiff("hello brave world", "hello world")).toEqual({
      index: 6,
      remove: 6,
      insert: "",
    });
  });
  it("computes replace", () => {
    expect(textDiff("cat", "car")).toEqual({
      index: 2,
      remove: 1,
      insert: "r",
    });
  });
  it("applies correctly round-trip", () => {
    const cases: Array<[string, string]> = [
      ["", "abc"],
      ["abc", ""],
      ["aaa", "aabaa"],
      ["sticky note", "sticky NOTE!"],
    ];
    for (const [a, b] of cases) {
      const d = textDiff(a, b)!;
      const applied =
        a.slice(0, d.index) + d.insert + a.slice(d.index + d.remove);
      expect(applied).toBe(b);
    }
  });
});
