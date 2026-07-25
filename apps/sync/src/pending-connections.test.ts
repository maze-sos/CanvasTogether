import { describe, expect, it } from "vitest";
import { PendingConnections } from "./pending-connections";

describe("PendingConnections", () => {
  it("counts only reservations for the requested document", () => {
    const pending = new PendingConnections();
    pending.reserve("room-a", "socket-1");
    pending.reserve("room-a", "socket-2");
    pending.reserve("room-b", "socket-3");

    expect(pending.count("room-a")).toBe(2);
    expect(pending.count("room-b")).toBe(1);
  });

  it("stops counting a released reservation", () => {
    const pending = new PendingConnections();
    pending.reserve("room", "socket-1");
    pending.release("room", "socket-1");
    expect(pending.count("room")).toBe(0);
  });

  it("expires reservations that were never released", () => {
    // There is no hook for "auth failed after the document load threw", so a
    // leaked reservation must heal on its own or it caps the room forever.
    let now = 1_000;
    const pending = new PendingConnections(500, () => now);
    pending.reserve("room", "socket-1");
    expect(pending.count("room")).toBe(1);

    now += 600;
    expect(pending.count("room")).toBe(0);
  });

  it("does not confuse documents whose names share a prefix", () => {
    const pending = new PendingConnections();
    pending.reserve("room", "socket-1");
    pending.reserve("room-extra", "socket-2");
    expect(pending.count("room")).toBe(1);
  });
});
