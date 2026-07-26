/**
 * Screenshots the public and signed-in pages so layout regressions are caught
 * by looking rather than by guessing. Signs a throwaway account in so the
 * dashboard, project and settings pages render with real data.
 *
 * Usage: tsx scripts/shots.ts [outDir]
 * Requires: web + api running (pnpm dev).
 */
import { chromium, type Page } from "playwright";
import { mkdirSync } from "fs";
import { randomUUID } from "crypto";

const WEB = process.env.WEB_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:3001";
const out = process.argv[2] ?? "shots";

interface Session {
  accessToken: string;
  refreshToken: string;
  user: unknown;
}

async function api<T>(path: string, body: unknown, token?: string): Promise<T> {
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

async function shoot(page: Page, name: string, full = true) {
  await page.waitForTimeout(700); // let entrance animations settle
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: full });
  console.log(`  ${name}.png`);
}

/** Fails loudly if a page can't actually be scrolled to its own content. */
async function assertScrollable(page: Page, label: string) {
  const info = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollHeight: doc.scrollHeight,
      clientHeight: doc.clientHeight,
      overflow: getComputedStyle(document.body).overflowY,
    };
  });
  if (info.scrollHeight <= info.clientHeight) return; // nothing below the fold
  await page.evaluate(() => window.scrollTo(0, 10_000));
  const y = await page.evaluate(() => window.scrollY);
  if (y < 50) {
    throw new Error(
      `${label} does not scroll (body overflow-y: ${info.overflow}, content ${info.scrollHeight}px in ${info.clientHeight}px)`,
    );
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  console.log(`  ✓ ${label} scrolls`);
}

async function main() {
  mkdirSync(out, { recursive: true });

  // --- seed an account with a project and a file -------------------------
  const email = `shots-${randomUUID()}@example.test`;
  const session = await api<Session>("/auth/register", {
    email,
    username: "Ada Lovelace",
    password: "correct horse battery",
  });
  const project = await api<{ id: string }>(
    "/projects",
    { name: "Q3 Product Discovery" },
    session.accessToken,
  );
  for (const name of ["Research wall", "Journey map", "Sprint retro"]) {
    await api(`/projects/${project.id}/files`, { name }, session.accessToken);
  }
  await api("/projects", { name: "Brand refresh" }, session.accessToken);

  const browser = await chromium.launch();

  for (const scheme of ["dark", "light"] as const) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 950 },
      deviceScaleFactor: 2,
      colorScheme: scheme,
    });
    const page = await context.newPage();

    // Pages must scroll: a global overflow:hidden meant for the canvas once
    // made every other page dead below the fold.
    page.on("load", () => undefined);

    console.log(`\n${scheme} scheme:`);
    // Public pages first, signed out.
    await page.goto(`${WEB}/`, { waitUntil: "networkidle" });
    await assertScrollable(page, "landing");
    await shoot(page, `${scheme}-landing`);
    await page.goto(`${WEB}/tutorials`, { waitUntil: "networkidle" });
    await assertScrollable(page, "tutorials");
    await shoot(page, `${scheme}-tutorials`);
    await page.goto(`${WEB}/login`, { waitUntil: "networkidle" });
    await shoot(page, `${scheme}-login`, false);
    await page.goto(`${WEB}/register`, { waitUntil: "networkidle" });
    await shoot(page, `${scheme}-register`, false);

    // Sign in by planting the session the app expects.
    await page.addInitScript((s: Session) => {
      localStorage.setItem("rcic.access", (s as Session).accessToken);
      localStorage.setItem("rcic.refresh", (s as Session).refreshToken);
      localStorage.setItem("rcic.user", JSON.stringify((s as Session).user));
    }, session);

    await page.goto(`${WEB}/dashboard`, { waitUntil: "networkidle" });
    await assertScrollable(page, "dashboard");
    await shoot(page, `${scheme}-dashboard`);
    await page.goto(`${WEB}/p/${project.id}`, { waitUntil: "networkidle" });
    await assertScrollable(page, "project");
    await shoot(page, `${scheme}-project`);

    // Dialogs
    await page.getByRole("button", { name: /members/i }).click();
    await shoot(page, `${scheme}-project-members`, false);
    await page.keyboard.press("Escape");
    await page.locator(".file-row").first().hover();
    await page
      .getByRole("button", { name: /^Share /i })
      .first()
      .click();
    await page.waitForTimeout(400);
    await shoot(page, `${scheme}-project-share`, false);
    await page.keyboard.press("Escape");

    await page.goto(`${WEB}/settings`, { waitUntil: "networkidle" });
    await assertScrollable(page, "settings");
    await shoot(page, `${scheme}-settings`);

    await context.close();
  }

  // Mobile, dark only — the layout, not the palette, is what's at risk.
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
  });
  const mp = await mobile.newPage();
  console.log("\nmobile:");
  await mp.goto(`${WEB}/`, { waitUntil: "networkidle" });
  await shoot(mp, "mobile-landing");
  await mp.goto(`${WEB}/tutorials`, { waitUntil: "networkidle" });
  await shoot(mp, "mobile-tutorials");
  await mobile.close();

  await browser.close();
  console.log(`\nwrote screenshots to ${out}/`);
}

main().catch((err) => {
  console.error("screenshots failed:", err.message);
  process.exit(1);
});
