/**
 * Seeds two rooms:
 *  - "demo"     a lively showcase canvas (sticky notes, shapes with physics, text)
 *  - "perf-150" 150 mixed objects for the performance check
 * Idempotent: reuses rooms by slug and replaces their content.
 */
import { PrismaClient } from "@prisma/client";
import * as Y from "yjs";

const prisma = new PrismaClient();

interface SeedObj {
  type: "shape" | "text" | "sticky";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  z?: number;
  fill?: string;
  fontSize?: number;
  shape?: "rect" | "ellipse" | "triangle";
  physics?: boolean;
  text?: string;
}

function buildDoc(objs: SeedObj[], createdBy: string): Buffer {
  const doc = new Y.Doc();
  const map = doc.getMap<Y.Map<unknown>>("objects");
  doc.transact(() => {
    objs.forEach((o, i) => {
      const m = new Y.Map<unknown>();
      m.set("type", o.type);
      m.set("x", o.x);
      m.set("y", o.y);
      m.set("w", o.w);
      m.set("h", o.h);
      m.set("rotation", o.rotation ?? 0);
      m.set("z", o.z ?? i);
      m.set("fill", o.fill ?? "#fde68a");
      m.set("stroke", "#111827");
      m.set("fontSize", o.fontSize ?? 18);
      m.set("shape", o.shape ?? "rect");
      m.set("url", "");
      m.set("physics", o.physics ?? false);
      m.set("createdBy", createdBy);
      if (o.type === "text" || o.type === "sticky") {
        const t = new Y.Text();
        t.insert(0, o.text ?? "");
        m.set("text", t);
      }
      map.set(`seed-${i}`, m);
    });
  });
  return Buffer.from(Y.encodeStateAsUpdate(doc));
}

async function upsertRoom(
  slug: string,
  name: string,
  userId: string,
  state: Buffer,
) {
  const room = await prisma.room.upsert({
    where: { slug },
    update: { name },
    create: { slug, name, createdById: userId },
  });
  await prisma.docSnapshot.upsert({
    where: { roomId: room.id },
    update: { state },
    create: { roomId: room.id, state },
  });
  // Log the seed as the first UpdateLog entry so time travel has a genesis.
  const count = await prisma.updateLog.count({ where: { roomId: room.id } });
  if (count === 0) {
    await prisma.updateLog.create({
      data: { roomId: room.id, actorId: userId, update: state },
    });
  }
  return room;
}

async function main() {
  let user = await prisma.user.findFirst({
    where: { username: "Canvas Guide" },
  });
  if (!user) {
    user = await prisma.user.create({
      data: { username: "Canvas Guide", color: "#8b5cf6", isGuest: false },
    });
  }

  const demo: SeedObj[] = [
    {
      type: "text",
      x: 40,
      y: -80,
      w: 720,
      h: 60,
      fontSize: 44,
      fill: "#f9fafb",
      text: "Welcome to CanvasTogether 🎨",
    },
    {
      type: "sticky",
      x: 40,
      y: 40,
      w: 210,
      h: 190,
      fill: "#fde68a",
      fontSize: 16,
      text: "Share this room's link to collaborate live — cursors, edits, everything syncs.",
    },
    {
      type: "sticky",
      x: 280,
      y: 70,
      w: 210,
      h: 190,
      fill: "#f9a8d4",
      rotation: -4,
      fontSize: 16,
      text: "Double-click any note to edit. Two people can type in the same note at once.",
    },
    {
      type: "sticky",
      x: 520,
      y: 40,
      w: 210,
      h: 190,
      fill: "#86efac",
      rotation: 3,
      fontSize: 16,
      text: "Try the 🎯 tool: grab a ball below and THROW it. The 🧲 tool attracts (Shift repels).",
    },
    {
      type: "sticky",
      x: 760,
      y: 80,
      w: 210,
      h: 190,
      fill: "#93c5fd",
      rotation: -2,
      fontSize: 16,
      text: "Go offline, keep editing, reconnect — your changes merge. Replay it all with ⏱.",
    },
    {
      type: "shape",
      x: 120,
      y: 340,
      w: 90,
      h: 90,
      shape: "ellipse",
      fill: "#ef4444",
      physics: true,
    },
    {
      type: "shape",
      x: 300,
      y: 360,
      w: 90,
      h: 90,
      shape: "ellipse",
      fill: "#f59e0b",
      physics: true,
    },
    {
      type: "shape",
      x: 480,
      y: 340,
      w: 100,
      h: 100,
      shape: "ellipse",
      fill: "#10b981",
      physics: true,
    },
    {
      type: "shape",
      x: 660,
      y: 370,
      w: 80,
      h: 80,
      shape: "rect",
      fill: "#8b5cf6",
      physics: true,
    },
    {
      type: "shape",
      x: 820,
      y: 340,
      w: 110,
      h: 95,
      shape: "triangle",
      fill: "#06b6d4",
      physics: true,
    },
    {
      type: "text",
      x: 120,
      y: 470,
      w: 600,
      h: 30,
      fontSize: 18,
      fill: "#8b93a5",
      text: "^ these have physics enabled — throw them at each other",
    },
  ];

  const perf: SeedObj[] = [];
  const fills = [
    "#fde68a",
    "#fca5a5",
    "#93c5fd",
    "#86efac",
    "#f9a8d4",
    "#c4b5fd",
  ];
  const shapes = ["rect", "ellipse", "triangle"] as const;
  for (let i = 0; i < 150; i++) {
    const col = i % 15;
    const row = Math.floor(i / 15);
    if (i % 5 === 4) {
      perf.push({
        type: "sticky",
        x: col * 260,
        y: row * 240,
        w: 200,
        h: 180,
        fill: fills[i % fills.length],
        fontSize: 15,
        text: `Note #${i} — smooth pan & zoom with 150 objects`,
        rotation: ((i * 7) % 9) - 4,
      });
    } else {
      perf.push({
        type: "shape",
        x: col * 260,
        y: row * 240,
        w: 120 + (i % 4) * 30,
        h: 100 + (i % 3) * 30,
        shape: shapes[i % 3],
        fill: fills[i % fills.length],
        physics: i % 7 === 0,
      });
    }
  }

  const demoRoom = await upsertRoom(
    "demo",
    "✨ Demo — start here",
    user.id,
    buildDoc(demo, user.id),
  );
  const perfRoom = await upsertRoom(
    "perf-150",
    "Perf test — 150 objects",
    user.id,
    buildDoc(perf, user.id),
  );
  console.log(`seeded: /r/${demoRoom.slug} and /r/${perfRoom.slug}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
