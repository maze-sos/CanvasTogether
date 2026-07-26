/**
 * Screenshots the workspace surfaces that only appear once real content exists:
 * the style panel's image controls, the voice-note card, the shortcut sheet and
 * the replay dialog.
 *
 * Usage: tsx scripts/workspace-shots.ts <outDir>
 * Requires: web + api + sync running (pnpm dev).
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "fs";
import { deflateSync } from "zlib";
import { join } from "path";

const WEB = process.env.WEB_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:3001";
const out = process.argv[2] ?? "workspace-shots";

/**
 * Builds a real PNG rather than pasting hand-assembled bytes — a fixture with a
 * wrong chunk length or CRC is rejected by the browser's decoder, which looks
 * exactly like an app bug in the screenshots.
 */
function makePng(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const at = row + 1 + x * 4;
      raw[at] = 90 + ((x * 8) % 140); // a visible gradient
      raw[at + 1] = 120 + ((y * 8) % 120);
      raw[at + 2] = 240;
      raw[at + 3] = 255;
    }
  }

  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function main() {
  mkdirSync(out, { recursive: true });
  const imagePath = join(out, "sample.png");
  writeFileSync(imagePath, makePng(120, 90));

  const auth = await fetch(`${API}/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "Shots" }),
  }).then((r) => r.json());

  const room = await fetch(`${API}/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${auth.accessToken}`,
    },
    body: JSON.stringify({ name: "Workspace tour" }),
  }).then((r) => r.json());

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    permissions: [],
  });
  await context.addInitScript((s) => {
    const session = s as {
      accessToken: string;
      refreshToken: string;
      user: unknown;
    };
    localStorage.setItem("rcic.access", session.accessToken);
    localStorage.setItem("rcic.refresh", session.refreshToken);
    localStorage.setItem("rcic.user", JSON.stringify(session.user));
  }, auth);

  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("  page error:", e.message));
  await page.goto(`${WEB}/f/${room.slug}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".status-pill.ok", { timeout: 20_000 });

  // The first-run tour, captured then dismissed.
  await page.waitForTimeout(1400);
  if (await page.locator(".coach-card").count()) {
    await page.screenshot({ path: `${out}/coach-marks.png` });
    console.log("  coach-marks.png");
    await page.getByRole("button", { name: "Skip the tour" }).click();
  }

  // Build a small board: sticky, text, shape.
  await page.keyboard.press("s");
  await page.mouse.click(560, 300);
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await page.mouse.click(900, 260);
  await page.keyboard.type("Live transforms now stream");
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.mouse.move(880, 420);
  await page.mouse.down();
  await page.mouse.move(1080, 560, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press("v");

  // Image upload through the toolbar's hidden file input.
  await page.locator('input[type="file"]').first().setInputFiles(imagePath);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/workspace-image.png` });
  console.log("  workspace-image.png (style panel shows image controls)");

  // Shortcut sheet.
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/shortcuts.png` });
  console.log("  shortcuts.png");
  await page.keyboard.press("Escape");

  // Replay dialog.
  await page.getByRole("button", { name: "Replay this session" }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/replay.png` });
  console.log("  replay.png");

  await browser.close();
  console.log(`\nwrote screenshots to ${out}/`);
}

main().catch((err) => {
  console.error("workspace shots failed:", err);
  process.exit(1);
});
