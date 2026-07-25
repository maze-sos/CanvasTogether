import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { mergeUpdates, planCompaction } from "./compact";

/** Produces a Yjs update that sets one key, as a client edit would. */
function updateSetting(
  key: string,
  value: string,
  base?: Uint8Array,
): Uint8Array {
  const doc = new Y.Doc();
  if (base) Y.applyUpdate(doc, base);
  const before = Y.encodeStateVector(doc);
  doc.getMap("objects").set(key, value);
  const update = Y.encodeStateAsUpdate(doc, before);
  doc.destroy();
  return update;
}

function readObjects(state: Uint8Array): Record<string, unknown> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  const out = doc.getMap("objects").toJSON();
  doc.destroy();
  return out;
}

describe("mergeUpdates", () => {
  it("folds updates onto an empty base", () => {
    const merged = mergeUpdates(null, [
      updateSetting("a", "1"),
      updateSetting("b", "2"),
    ]);
    expect(readObjects(merged)).toEqual({ a: "1", b: "2" });
  });

  it("folds updates onto an existing snapshot", () => {
    const base = mergeUpdates(null, [updateSetting("a", "1")]);
    const merged = mergeUpdates(base, [updateSetting("b", "2", base)]);
    expect(readObjects(merged)).toEqual({ a: "1", b: "2" });
  });

  it("is idempotent — re-applying an update already in the base is a no-op", () => {
    // This is what makes the high-water mark safe to advance optimistically:
    // processing a log id twice cannot corrupt state.
    const first = updateSetting("a", "1");
    const base = mergeUpdates(null, [first]);
    const merged = mergeUpdates(base, [first, first]);
    expect(readObjects(merged)).toEqual({ a: "1" });
  });

  it("returns the base unchanged when there are no updates", () => {
    const base = mergeUpdates(null, [updateSetting("a", "1")]);
    expect(readObjects(mergeUpdates(base, []))).toEqual({ a: "1" });
  });
});

describe("planCompaction", () => {
  it("skips a room with no log rows at all", () => {
    expect(planCompaction(null, null).skip).toBe(true);
  });

  it("starts from zero for a room that has never been compacted", () => {
    expect(planCompaction(10n, null)).toEqual({ skip: false, fromLogId: 0n });
  });

  it("skips when nothing new has been logged since the last run", () => {
    expect(planCompaction(10n, 10n).skip).toBe(true);
  });

  it("resumes from the high-water mark rather than replaying history", () => {
    // The previous implementation paged from id 0 every run, so a busy room's
    // job cost grew without bound.
    expect(planCompaction(500n, 400n)).toEqual({
      skip: false,
      fromLogId: 400n,
    });
  });

  it("skips if the mark is somehow ahead of the log", () => {
    expect(planCompaction(5n, 9n).skip).toBe(true);
  });
});
