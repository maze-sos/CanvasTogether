/**
 * Records a replay through the UI and checks the downloaded file is a real
 * WebM — a MediaRecorder that silently produces zero frames still yields a
 * file, so size and the EBML magic are both asserted.
 *
 * Usage: tsx scripts/replay-recording-check.ts <outDir>
 * Requires: web + api + sync running (pnpm dev).
 */
import { chromium } from "playwright";
import { statSync, readFileSync } from "fs";

const WEB = process.env.WEB_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:3001";
const out = process.argv[2];

(async () => {
  const auth = await fetch(`${API}/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "Recorder" }),
  }).then((r) => r.json());
  const room = await fetch(`${API}/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${auth.accessToken}`,
    },
    body: JSON.stringify({ name: "Recording test" }),
  }).then((r) => r.json());

  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    acceptDownloads: true,
  });
  await ctx.addInitScript((raw) => {
    const s = raw as {
      accessToken: string;
      refreshToken: string;
      user: unknown;
    };
    localStorage.setItem("rcic.access", s.accessToken);
    localStorage.setItem("rcic.refresh", s.refreshToken);
    localStorage.setItem("rcic.user", JSON.stringify(s.user));
    localStorage.setItem("rcic.coached", "1");
  }, auth);
  const page = await ctx.newPage();
  await page.goto(`${WEB}/f/${room.slug}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".status-pill.ok", { timeout: 20000 });

  // A few objects so the replay has something to show.
  for (const [i, key] of ["s", "r", "o"].entries()) {
    await page.keyboard.press(key);
    await page.mouse.move(500 + i * 180, 300);
    await page.mouse.down();
    await page.mouse.move(620 + i * 180, 420, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("v");
  await page.waitForTimeout(1500);

  await page.getByRole("button", { name: "Replay this session" }).click();
  await page.waitForSelector("text=Save video", { timeout: 15000 });

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 90000 }),
    page.getByRole("button", { name: "Save video" }).click(),
  ]);
  const path = `${out}/replay.webm`;
  await download.saveAs(path);

  const size = statSync(path).size;
  const head = readFileSync(path).subarray(0, 4);
  const isWebm =
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3;
  console.log(
    `  file: ${download.suggestedFilename()}  ${size} bytes  EBML header: ${isWebm}`,
  );
  if (!isWebm || size < 5000)
    throw new Error("downloaded file is not a usable WebM");
  console.log("✓ replay recorded and downloaded as a valid WebM");
  await browser.close();
})().catch((e) => {
  console.error("RECORDING CHECK FAILED:", e.message);
  process.exit(1);
});
