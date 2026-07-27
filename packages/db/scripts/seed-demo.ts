/**
 * Seeds two rooms:
 *  - "demo"     a lively showcase canvas (sticky notes, shapes with physics,
 *               text, lines/connectors, polygons/stars, rich text, a section
 *               with members already dropped in, and a group)
 *  - "perf-150" 150 mixed objects for the performance check
 * Idempotent: reuses rooms by slug and replaces their content.
 */
import { PrismaClient } from "@prisma/client";
import * as Y from "yjs";

const prisma = new PrismaClient();

interface SeedObj {
  /** Explicit id, for objects referenced elsewhere (connectors, groups,
   * sections). Defaults to `seed-${index}` when omitted. */
  id?: string;
  type: "shape" | "text" | "sticky" | "group" | "section";
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  z?: number;
  fill?: string;
  stroke?: string;
  fontSize?: number;
  shape?: "rect" | "ellipse" | "triangle" | "line" | "arrow" | "polygon" | "star";
  physics?: boolean;
  text?: string;
  name?: string;
  // Stroke/shadow/corner styling — omitted fields fall back to the app's
  // own OBJECT_DEFAULTS, so only set what should differ from that.
  dash?: "solid" | "dashed" | "dotted";
  strokeWidth?: number;
  cornerRadius?: number;
  shadow?: boolean;
  shadowBlur?: number;
  shadowColor?: string;
  // Polygon / star.
  sides?: number;
  starPoints?: number;
  innerRadius?: number;
  // Connector line: object ids to snap between.
  connectFrom?: string;
  connectTo?: string;
  flip?: boolean;
  // Whole-object text formatting.
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontFamily?: string;
  textAlign?: "left" | "center" | "right";
  // Membership.
  groupId?: string;
  sectionId?: string;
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
      m.set("stroke", o.stroke ?? "#111827");
      m.set("fontSize", o.fontSize ?? 18);
      m.set("shape", o.shape ?? "rect");
      m.set("url", "");
      m.set("physics", o.physics ?? false);
      m.set("createdBy", createdBy);
      if (o.name) m.set("name", o.name);
      if (o.dash) m.set("dash", o.dash);
      if (o.strokeWidth !== undefined) m.set("strokeWidth", o.strokeWidth);
      if (o.cornerRadius !== undefined) m.set("cornerRadius", o.cornerRadius);
      if (o.shadow !== undefined) m.set("shadow", o.shadow);
      if (o.shadowBlur !== undefined) m.set("shadowBlur", o.shadowBlur);
      if (o.shadowColor) m.set("shadowColor", o.shadowColor);
      if (o.sides !== undefined) m.set("sides", o.sides);
      if (o.starPoints !== undefined) m.set("starPoints", o.starPoints);
      if (o.innerRadius !== undefined) m.set("innerRadius", o.innerRadius);
      if (o.connectFrom) m.set("connectFrom", o.connectFrom);
      if (o.connectTo) m.set("connectTo", o.connectTo);
      if (o.flip !== undefined) m.set("flip", o.flip);
      if (o.bold !== undefined) m.set("bold", o.bold);
      if (o.italic !== undefined) m.set("italic", o.italic);
      if (o.underline !== undefined) m.set("underline", o.underline);
      if (o.fontFamily) m.set("fontFamily", o.fontFamily);
      if (o.textAlign) m.set("textAlign", o.textAlign);
      if (o.groupId) m.set("groupId", o.groupId);
      if (o.sectionId) m.set("sectionId", o.sectionId);
      if (o.type === "text" || o.type === "sticky") {
        const t = new Y.Text();
        t.insert(0, o.text ?? "");
        m.set("text", t);
      }
      map.set(o.id ?? `seed-${i}`, m);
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
      text: "Welcome to CanvasTogether",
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
      text: "Try the grab tool: grab a ball below and THROW it. The magnet tool attracts (Shift repels).",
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

    // -------------------------------------------------------------- shapes
    {
      type: "text",
      x: 40,
      y: 570,
      w: 500,
      h: 30,
      fontSize: 20,
      fill: "#f9fafb",
      text: "More shapes and stroke styles",
    },
    {
      type: "shape",
      shape: "polygon",
      x: 40,
      y: 620,
      w: 120,
      h: 120,
      sides: 6,
      fill: "#2dd4bf",
      stroke: "#0f766e",
      strokeWidth: 3,
    },
    {
      type: "shape",
      shape: "star",
      x: 200,
      y: 620,
      w: 120,
      h: 120,
      starPoints: 5,
      innerRadius: 0.45,
      fill: "#fbbf24",
      stroke: "#b45309",
      strokeWidth: 2,
      shadow: true,
      shadowBlur: 16,
      shadowColor: "#b45309",
    },
    {
      type: "shape",
      shape: "rect",
      x: 360,
      y: 620,
      w: 130,
      h: 120,
      fill: "#fca5a5",
      stroke: "#ef4444",
      strokeWidth: 4,
      dash: "dashed",
      cornerRadius: 28,
    },
    {
      id: "seed-line-1",
      type: "shape",
      shape: "line",
      x: 530,
      y: 630,
      w: 140,
      h: 100,
      stroke: "#93c5fd",
      strokeWidth: 3,
      dash: "dotted",
    },
    {
      type: "shape",
      shape: "arrow",
      x: 700,
      y: 650,
      w: 150,
      h: 90,
      flip: true,
      stroke: "#f9a8d4",
      strokeWidth: 3,
    },

    // ----------------------------------------------------------- connector
    {
      id: "seed-conn-a",
      type: "shape",
      shape: "ellipse",
      x: 900,
      y: 620,
      w: 90,
      h: 90,
      fill: "#c4b5fd",
      stroke: "#7c3aed",
    },
    {
      id: "seed-conn-b",
      type: "shape",
      shape: "rect",
      x: 1080,
      y: 700,
      w: 100,
      h: 80,
      fill: "#c4b5fd",
      stroke: "#7c3aed",
    },
    {
      type: "shape",
      shape: "line",
      x: 945,
      y: 665,
      w: 185,
      h: 75,
      stroke: "#a78bfa",
      strokeWidth: 2,
      connectFrom: "seed-conn-a",
      connectTo: "seed-conn-b",
    },
    {
      type: "text",
      x: 900,
      y: 800,
      w: 320,
      h: 40,
      fontSize: 13,
      fill: "#8b93a5",
      text: "^ a connector — drag either shape and the line follows",
    },

    // ------------------------------------------------------------- richtext
    {
      type: "text",
      x: 40,
      y: 880,
      w: 500,
      h: 30,
      fontSize: 20,
      fill: "#f9fafb",
      text: "Rich text formatting",
    },
    {
      type: "text",
      x: 40,
      y: 930,
      w: 220,
      h: 40,
      fontSize: 22,
      fill: "#f9fafb",
      bold: true,
      text: "Bold",
    },
    {
      type: "text",
      x: 280,
      y: 930,
      w: 220,
      h: 40,
      fontSize: 22,
      fill: "#f9fafb",
      italic: true,
      text: "Italic",
    },
    {
      type: "text",
      x: 520,
      y: 930,
      w: 220,
      h: 40,
      fontSize: 22,
      fill: "#f9fafb",
      underline: true,
      text: "Underlined",
    },
    {
      type: "text",
      x: 760,
      y: 930,
      w: 260,
      h: 40,
      fontSize: 20,
      fill: "#86efac",
      fontFamily: "JetBrains Mono",
      text: "Monospace",
    },
    {
      type: "sticky",
      x: 1040,
      y: 900,
      w: 220,
      h: 120,
      fill: "#fde68a",
      fontSize: 16,
      textAlign: "center",
      text: "Centered note text",
    },

    // -------------------------------------------------------------- section
    {
      id: "seed-section-1",
      type: "section",
      name: "Sprint backlog",
      x: 40,
      y: 1060,
      w: 480,
      h: 300,
    },
    {
      type: "sticky",
      x: 70,
      y: 1120,
      w: 190,
      h: 170,
      fill: "#fde68a",
      fontSize: 15,
      text: "Sections already have items dropped in — drag one out, or drag a new one in.",
      sectionId: "seed-section-1",
    },
    {
      type: "sticky",
      x: 290,
      y: 1150,
      w: 190,
      h: 170,
      fill: "#93c5fd",
      rotation: -3,
      fontSize: 15,
      text: "Dragging the section moves everything inside it too.",
      sectionId: "seed-section-1",
    },

    // ---------------------------------------------------------------- group
    {
      type: "text",
      x: 600,
      y: 1030,
      w: 400,
      h: 30,
      fontSize: 20,
      fill: "#f9fafb",
      text: "A group of shapes",
    },
    {
      id: "seed-group-1",
      type: "group",
      name: "Traffic light",
      x: 0,
      y: 0,
      w: 160,
      h: 100,
    },
    {
      type: "shape",
      shape: "ellipse",
      x: 650,
      y: 1080,
      w: 70,
      h: 70,
      fill: "#ef4444",
      groupId: "seed-group-1",
    },
    {
      type: "shape",
      shape: "ellipse",
      x: 650,
      y: 1170,
      w: 70,
      h: 70,
      fill: "#f59e0b",
      groupId: "seed-group-1",
    },
    {
      type: "shape",
      shape: "ellipse",
      x: 650,
      y: 1260,
      w: 70,
      h: 70,
      fill: "#10b981",
      groupId: "seed-group-1",
    },
    {
      type: "text",
      x: 750,
      y: 1150,
      w: 260,
      h: 60,
      fontSize: 14,
      fill: "#8b93a5",
      text: "Selecting or dragging the group highlights the whole thing for everyone, not just the pieces.",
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
