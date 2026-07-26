/**
 * Drives two real browsers against the same canvas and asserts that what one
 * person does is visible to the other *while* they are doing it.
 *
 * These are the behaviours that only exist when two clients are connected, so
 * they cannot be covered by unit tests or a single-page check.
 *
 * Usage: tsx scripts/collab-drill.ts [screenshotDir]
 * Requires: web + api + sync running (pnpm dev).
 */
import { chromium, type Browser, type Page } from "playwright";
import { mkdirSync } from "fs";

const WEB = process.env.WEB_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:3001";
const shots = process.argv[2];

interface Session {
  accessToken: string;
  refreshToken: string;
  user: { id: string; username: string };
}

async function post<T>(
  path: string,
  body: unknown,
  token?: string,
): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function openCanvas(
  browser: Browser,
  slug: string,
  session: Session,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 820 },
  });
  await context.addInitScript((s: Session) => {
    localStorage.setItem("rcic.access", s.accessToken);
    localStorage.setItem("rcic.refresh", s.refreshToken);
    localStorage.setItem("rcic.user", JSON.stringify(s.user));
    localStorage.setItem("rcic.coached", "1"); // skip the first-run tour
  }, session);
  const page = await context.newPage();
  page.on("pageerror", (err) => console.error("  page error:", err.message));
  await page.goto(`${WEB}/f/${slug}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".status-pill.ok", { timeout: 20_000 });
  return page;
}

/** Reads the shared document straight out of the page's Yjs state. */
async function objectsOf(page: Page) {
  return page.evaluate("window.__rcic ? window.__rcic.objects() : null");
}

async function waitFor(
  check: () => Promise<boolean>,
  ms: number,
  label: string,
) {
  const t0 = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${label}`);
    await new Promise((r) => setTimeout(r, 120));
  }
}

async function main() {
  if (shots) mkdirSync(shots, { recursive: true });

  const alice = await post<Session>("/auth/guest", { username: "Alice" });
  const bob = await post<Session>("/auth/guest", { username: "Bob" });
  const room = await post<{ slug: string }>(
    "/rooms",
    { name: "Collab drill" },
    alice.accessToken,
  );

  const browser = await chromium.launch();
  const a = await openCanvas(browser, room.slug, alice);
  const b = await openCanvas(browser, room.slug, bob);
  console.log("✓ both clients connected");

  // --- 1. draw a rectangle on A, expect it on B --------------------------
  await a.keyboard.press("r");
  await a.mouse.move(500, 300);
  await a.mouse.down();
  await a.mouse.move(720, 460, { steps: 12 });
  await a.mouse.up();

  await waitFor(
    async () => {
      const objs = (await objectsOf(b)) as { type: string }[] | null;
      return Boolean(objs?.some((o) => o.type === "shape"));
    },
    10_000,
    "B sees A's new shape",
  );
  console.log("✓ shape created by A appears for B");

  // --- 2. live resize: B must see intermediate sizes ----------------------
  // Aim at the object's real screen box: opening a room fits the viewport to
  // its contents, so anything drawn before that has moved.
  await a.keyboard.press("v");
  const shapeId = ((await objectsOf(a)) as { id: string; type: string }[]).find(
    (o) => o.type === "shape",
  )!.id;

  const box = (await a.evaluate(
    `window.__rcic.screenRect(${JSON.stringify(shapeId)})`,
  )) as { x: number; y: number; w: number; h: number };

  await a.mouse.click(box.x + box.w / 2, box.y + box.h / 2); // select it
  await a.waitForTimeout(300);

  // Passed as source text, not a function: tsx compiles inline functions with
  // esbuild's keepNames helper, and the injected `__name` reference doesn't
  // exist inside the page.
  await b.evaluate(`
    window.__sizes = [];
    (function sample() {
      var width = window.__rcic ? window.__rcic.previewWidth() : null;
      if (width !== null) window.__sizes.push(width);
      requestAnimationFrame(sample);
    })();
  `);

  // Drag the bottom-right handle slowly enough to produce several frames.
  const hx = box.x + box.w;
  const hy = box.y + box.h;
  await a.mouse.move(hx, hy);
  await a.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await a.mouse.move(hx + i * 10, hy + i * 5);
    await a.waitForTimeout(45);
  }
  await a.mouse.up();

  const observed = (await b.evaluate("window.__sizes || []")) as number[];
  const distinct = new Set(observed.map((n) => Math.round(n))).size;
  console.log(
    `  B observed ${distinct} distinct widths during A's resize (${observed.length} samples)`,
  );
  if (distinct < 3) {
    throw new Error(
      "resize was not visible live on B — only the final size arrived",
    );
  }
  console.log("✓ resize streams to B while it happens");

  // --- 3. peer selection outline ----------------------------------------
  await waitFor(
    async () =>
      (await b.evaluate(
        "window.__rcic ? window.__rcic.peerSelectionCount() : 0",
      )) > 0,
    6000,
    "B sees A's selection",
  );
  console.log("✓ B can see what A has selected");

  // --- 4. grouping -------------------------------------------------------
  await a.keyboard.press("r");
  await a.mouse.move(400, 560);
  await a.mouse.down();
  await a.mouse.move(520, 650, { steps: 8 });
  await a.mouse.up();
  await a.keyboard.press("v");
  await a.keyboard.down("Control");
  await a.keyboard.press("a");
  await a.keyboard.up("Control");
  // Ctrl+A isn't bound; select both by marquee instead.
  await a.mouse.move(320, 240);
  await a.mouse.down();
  await a.mouse.move(900, 720, { steps: 12 });
  await a.mouse.up();
  await a.keyboard.down("Control");
  await a.keyboard.press("g");
  await a.keyboard.up("Control");

  await waitFor(
    async () => {
      const objs = (await objectsOf(b)) as { type: string }[] | null;
      return Boolean(objs?.some((o) => o.type === "group"));
    },
    8000,
    "B sees the group",
  );
  console.log("✓ grouping replicates to B");

  if (shots) {
    await a.screenshot({ path: `${shots}/collab-a.png` });
    await b.screenshot({ path: `${shots}/collab-b.png` });
    console.log(`  screenshots in ${shots}/`);
  }

  await browser.close();
  console.log("\nALL COLLABORATION CHECKS PASSED");
  process.exit(0);
}

main().catch((err) => {
  console.error("COLLAB DRILL FAILED:", err.message);
  process.exit(1);
});
