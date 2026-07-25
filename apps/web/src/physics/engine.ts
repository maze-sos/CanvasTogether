import Matter from "matter-js";
import type { PhysicsDelta } from "@rcic/shared";
import type { CanvasObj } from "../yjs/objects";

export interface PhysicsCallbacks {
  /** Push in-flight positions into the render override map (zustand). */
  setOverrides: (
    o: Record<string, { x: number; y: number; r: number }>,
  ) => void;
  /** Broadcast my owned objects' deltas over awareness (ephemeral, unlogged). */
  broadcast: (phys: Record<string, PhysicsDelta>) => void;
  /** Commit a RESTING position to Yjs — the only physics write that persists. */
  commit: (
    id: string,
    patch: { x: number; y: number; rotation: number },
  ) => void;
}

interface PeerInfo {
  clientId: number;
  deltas: Record<string, PhysicsDelta>;
}

const FORCE_RADIUS = 600;

/**
 * Client-side physics. Ownership rule: the last client to grab/throw an object
 * simulates it and broadcasts in-flight positions at ~20Hz via awareness.
 * On Matter's sleep the owner commits the resting position to Yjs once.
 * If an owner disconnects mid-flight, the lowest remaining clientID adopts.
 */
export class PhysicsController {
  private engine = Matter.Engine.create({ enableSleeping: true });
  private bodies = new Map<string, Matter.Body>();
  private bodyMeta = new Map<
    string,
    { w: number; h: number; physics: boolean }
  >();
  private owned = new Set<string>();
  private grabbed: string | null = null;
  private grabSamples: { x: number; y: number; t: number }[] = [];
  private force: { x: number; y: number; repel: boolean } | null = null;
  private peerDeltas = new Map<
    string,
    { delta: PhysicsDelta; clientId: number; receivedAt: number }
  >();
  /** Smoothed render positions for peer-simulated objects (dead reckoning). */
  private renderPos = new Map<string, { x: number; y: number; r: number }>();
  private prevPeerObjects = new Set<string>();
  private objects = new Map<string, CanvasObj>();
  private raf = 0;
  private lastBroadcast = 0;
  private myClientId = 0;
  private peerClientIds: number[] = [];
  private destroyed = false;

  constructor(private cb: PhysicsCallbacks) {
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 0; // top-down canvas: objects glide, no falling
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  setClientId(id: number) {
    this.myClientId = id;
  }

  // ------------------------------------------------------------------ sync
  syncObjects(objs: CanvasObj[]) {
    const seen = new Set<string>();
    for (const o of objs) {
      this.objects.set(o.id, o);
      seen.add(o.id);
      const meta = this.bodyMeta.get(o.id);
      let body = this.bodies.get(o.id);
      if (
        !body ||
        !meta ||
        Math.abs(meta.w - o.w) > 1 ||
        Math.abs(meta.h - o.h) > 1
      ) {
        if (body) Matter.Composite.remove(this.engine.world, body);
        body = Matter.Bodies.rectangle(o.x + o.w / 2, o.y + o.h / 2, o.w, o.h, {
          angle: (o.rotation * Math.PI) / 180,
          frictionAir: 0.035,
          restitution: 0.85,
          isStatic: true,
        });
        Matter.Composite.add(this.engine.world, body);
        this.bodies.set(o.id, body);
      }
      this.bodyMeta.set(o.id, { w: o.w, h: o.h, physics: o.physics });

      // Objects I don't simulate follow the document / peer deltas.
      if (!this.owned.has(o.id) && !this.peerDeltas.has(o.id)) {
        Matter.Body.setStatic(body, true);
        Matter.Body.setPosition(body, { x: o.x + o.w / 2, y: o.y + o.h / 2 });
        Matter.Body.setAngle(body, (o.rotation * Math.PI) / 180);
        Matter.Body.setVelocity(body, { x: 0, y: 0 });
      }
    }
    for (const [id, body] of this.bodies) {
      if (!seen.has(id)) {
        Matter.Composite.remove(this.engine.world, body);
        this.bodies.delete(id);
        this.bodyMeta.delete(id);
        this.owned.delete(id);
        this.objects.delete(id);
      }
    }
  }

  // ------------------------------------------------------------- interaction
  grab(id: string, pos: { x: number; y: number }) {
    const obj = this.objects.get(id);
    const body = this.bodies.get(id);
    if (!obj || !body) return;
    this.own(id);
    this.grabbed = id;
    this.grabSamples = [{ ...pos, t: performance.now() }];
    Matter.Body.setPosition(body, pos);
    Matter.Body.setVelocity(body, { x: 0, y: 0 });
  }

  moveGrab(pos: { x: number; y: number }) {
    if (!this.grabbed) return;
    const body = this.bodies.get(this.grabbed);
    if (!body) return;
    Matter.Body.setPosition(body, pos);
    Matter.Body.setVelocity(body, { x: 0, y: 0 });
    this.grabSamples.push({ ...pos, t: performance.now() });
    if (this.grabSamples.length > 6) this.grabSamples.shift();
  }

  /** Throw: velocity from recent pointer samples. */
  release() {
    if (!this.grabbed) return;
    const body = this.bodies.get(this.grabbed);
    this.grabbed = null;
    if (!body) return;
    const s = this.grabSamples;
    if (s.length >= 2) {
      const a = s[0];
      const b = s[s.length - 1];
      const dt = Math.max(16, b.t - a.t);
      // Matter velocity ≈ px per 16.7ms step
      const vx = ((b.x - a.x) / dt) * 16.7;
      const vy = ((b.y - a.y) / dt) * 16.7;
      Matter.Body.setVelocity(body, {
        x: Math.max(-60, Math.min(60, vx)),
        y: Math.max(-60, Math.min(60, vy)),
      });
    }
  }

  setForce(pos: { x: number; y: number }, repel: boolean) {
    this.force = { ...pos, repel: repel || this.force?.repel === true };
  }

  clearForce() {
    this.force = null;
  }

  /** After a plain drag ends on a physics object, wake neighbours it may now overlap. */
  nudgeFromDrag(id: string, dx: number, dy: number) {
    const obj = this.objects.get(id);
    if (!obj?.physics) return;
    if (Math.hypot(dx, dy) < 2) return;
    for (const [oid, body] of this.bodies) {
      if (oid !== id && !body.isStatic) Matter.Sleeping.set(body, false);
    }
  }

  // ---------------------------------------------------------------- peers
  updatePeers(peers: PeerInfo[]) {
    this.peerClientIds = peers.map((p) => p.clientId);
    const now = performance.now();
    const next = new Map<
      string,
      { delta: PhysicsDelta; clientId: number; receivedAt: number }
    >();
    for (const p of peers) {
      for (const [id, delta] of Object.entries(p.deltas)) {
        const existing = next.get(id);
        if (!existing || delta.ts > existing.delta.ts) {
          // Keep the receipt clock stable while the same sample is re-observed,
          // so extrapolation measures time since the sample actually arrived.
          const prev = this.peerDeltas.get(id);
          const receivedAt =
            prev && prev.delta.ts === delta.ts ? prev.receivedAt : now;
          next.set(id, { delta, clientId: p.clientId, receivedAt });
        }
      }
    }

    // Adoption: object was peer-simulated, its owner vanished mid-flight, and
    // I'm the lowest clientID still here → I take over so it doesn't freeze.
    for (const id of this.prevPeerObjects) {
      if (next.has(id) || this.owned.has(id)) continue;
      const stale = this.peerDeltas.get(id);
      if (!stale) continue;
      const speed = Math.hypot(stale.delta.vx, stale.delta.vy);
      const iAmLowest = this.peerClientIds.every((c) => this.myClientId < c);
      if (speed > 1 && iAmLowest) {
        const body = this.bodies.get(id);
        const obj = this.objects.get(id);
        if (body && obj) {
          this.own(id);
          Matter.Body.setPosition(body, {
            x: stale.delta.x + obj.w / 2,
            y: stale.delta.y + obj.h / 2,
          });
          Matter.Body.setVelocity(body, {
            x: stale.delta.vx,
            y: stale.delta.vy,
          });
        }
      }
    }

    this.peerDeltas = next;
    this.prevPeerObjects = new Set(next.keys());
    for (const id of this.renderPos.keys()) {
      if (!next.has(id)) this.renderPos.delete(id);
    }

    // Peer-simulated bodies: kinematic followers in my world so collisions resolve.
    for (const [id, { delta }] of next) {
      const body = this.bodies.get(id);
      const obj = this.objects.get(id);
      if (!body || !obj) continue;
      if (this.owned.has(id)) {
        // Someone else grabbed it after me — they win, I stop simulating.
        if (delta.ts > 0) this.disown(id, false);
      }
      Matter.Body.setStatic(body, true);
      Matter.Body.setPosition(body, {
        x: delta.x + obj.w / 2,
        y: delta.y + obj.h / 2,
      });
      Matter.Body.setAngle(body, (delta.r * Math.PI) / 180);
    }
  }

  // ----------------------------------------------------------------- loop
  private own(id: string) {
    const body = this.bodies.get(id);
    if (!body) return;
    this.owned.add(id);
    Matter.Body.setStatic(body, false);
    Matter.Sleeping.set(body, false);
  }

  private disown(id: string, commit: boolean) {
    const body = this.bodies.get(id);
    const obj = this.objects.get(id);
    this.owned.delete(id);
    if (body && obj && commit) {
      this.cb.commit(id, {
        x: body.position.x - obj.w / 2,
        y: body.position.y - obj.h / 2,
        rotation: Math.round(((body.angle * 180) / Math.PI) * 10) / 10,
      });
    }
    if (body) Matter.Body.setStatic(body, true);
  }

  private loop() {
    if (this.destroyed) return;
    const hasWork =
      this.owned.size > 0 || this.force !== null || this.peerDeltas.size > 0;

    if (this.force) {
      // Attract/repel: claim unowned physics objects in radius, apply force.
      for (const [id, obj] of this.objects) {
        if (!obj.physics) continue;
        if (this.peerDeltas.has(id)) continue; // someone else is simulating it
        const body = this.bodies.get(id);
        if (!body) continue;
        const dx = this.force.x - body.position.x;
        const dy = this.force.y - body.position.y;
        const dist = Math.hypot(dx, dy);
        if (dist > FORCE_RADIUS) continue;
        if (!this.owned.has(id)) this.own(id);
        const dir = this.force.repel ? -1 : 1;
        const strength =
          (0.004 * body.mass * (1 - dist / FORCE_RADIUS)) /
          Math.max(dist / 100, 0.4);
        Matter.Body.applyForce(body, body.position, {
          x: dir * dx * strength * 0.01,
          y: dir * dy * strength * 0.01,
        });
        Matter.Sleeping.set(body, false);
      }
    }

    if (hasWork) {
      Matter.Engine.update(this.engine, 16.7);

      const overrides: Record<string, { x: number; y: number; r: number }> = {};
      const deltas: Record<string, PhysicsDelta> = {};
      const done: string[] = [];

      for (const id of this.owned) {
        const body = this.bodies.get(id);
        const obj = this.objects.get(id);
        if (!body || !obj) continue;
        const x = body.position.x - obj.w / 2;
        const y = body.position.y - obj.h / 2;
        const r = (body.angle * 180) / Math.PI;
        if (body.isSleeping && this.grabbed !== id) {
          done.push(id);
          continue;
        }
        overrides[id] = { x, y, r };
        deltas[id] = {
          x,
          y,
          r,
          vx: body.velocity.x,
          vy: body.velocity.y,
          ts: Date.now(),
        };
      }

      // Resting: single Yjs commit, release ownership, drop from awareness.
      for (const id of done) this.disown(id, true);

      // Peer-simulated objects: dead reckoning instead of raw ~20Hz steps.
      // Extrapolate along the last known velocity, then ease the rendered
      // position toward that target so remote flight looks as smooth as local.
      const tNow = performance.now();
      for (const [id, { delta, receivedAt }] of this.peerDeltas) {
        const obj = this.objects.get(id);
        if (!obj) continue;
        const frames = Math.min((tNow - receivedAt) / 16.7, 15); // cap ~250ms
        const tx = delta.x + delta.vx * frames;
        const ty = delta.y + delta.vy * frames;
        let rp = this.renderPos.get(id);
        if (!rp || Math.hypot(tx - rp.x, ty - rp.y) > 400) {
          rp = { x: tx, y: ty, r: delta.r }; // first sample / big jump: snap
        } else {
          rp = {
            x: rp.x + (tx - rp.x) * 0.35,
            y: rp.y + (ty - rp.y) * 0.35,
            r: rp.r + (delta.r - rp.r) * 0.35,
          };
        }
        this.renderPos.set(id, rp);
        overrides[id] = rp;
      }

      this.cb.setOverrides(overrides);

      const now = performance.now();
      if (now - this.lastBroadcast > 50 || done.length > 0) {
        this.lastBroadcast = now;
        this.cb.broadcast(deltas);
      }
    }

    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    Matter.Engine.clear(this.engine);
  }
}
