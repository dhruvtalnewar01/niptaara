import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

const HINGLISH_CAPTURE =
  "Kal presentation deni hai. Mira ko quotation bhejna hai for 3 posters at ₹1,250 each with ₹250 off the whole order.";

test.describe("Phase 1 · Cold-start input preservation and Sort reliability", () => {
  for (const vp of VIEWPORTS) {
    test(`10 consecutive clean-context cold-start trials on ${vp.name} (${vp.width}x${vp.height})`, async ({
      browser,
      baseURL,
    }) => {
      test.setTimeout(300_000);
      const timingsMs: number[] = [];

      for (let trial = 1; trial <= 10; trial += 1) {
        const ctx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          locale: "en-IN",
          timezoneId: "Asia/Kolkata",
        });
        const page = await ctx.newPage();

        // On even trials simulate failed capabilities + delayed session API to verify zero blocking of text input or local Sort
        if (trial % 2 === 0) {
          await page.route("**/api/v2/capabilities", (route) =>
            route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"offline"}' })
          );
          await page.route("**/api/v2/auth/session", async (route) => {
            await new Promise((r) => setTimeout(r, 350));
            await route.continue();
          });
        }

        const startedAt = Date.now();
        await page.goto(`${baseURL}/workspace`, { waitUntil: "domcontentloaded" });

        const composer = page.getByRole("textbox", { name: /What have you been putting off/i });
        await expect(composer).toBeVisible();

        // Immediate entry on cold start (alternate direct fill/paste and keyboard typing)
        if (trial % 3 === 0) {
          await composer.click();
          await page.keyboard.insertText(HINGLISH_CAPTURE);
        } else {
          await composer.fill(HINGLISH_CAPTURE);
        }

        await expect(composer).toHaveValue(HINGLISH_CAPTURE);

        const sortBtn = page.getByRole("button", { name: /Sort my tasks/i });
        await expect(sortBtn).toBeEnabled();

        // Rapid double-click on trial 5 to verify single navigation and zero duplicate split
        if (trial === 5) {
          await sortBtn.dblclick();
        } else {
          await sortBtn.click();
        }

        await page.waitForURL(/\/assistant$/, { timeout: 15_000, waitUntil: "domcontentloaded" });
        await expect(page.getByText(/Found 2 tasks/i)).toBeVisible();
        await expect(page.locator('input[value*="Mira"]').first()).toBeVisible();

        const elapsed = Date.now() - startedAt;
        timingsMs.push(elapsed);

        await ctx.close();
      }

      const sorted = [...timingsMs].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
      console.log(
        `[Phase 1 ${vp.name}] 10/10 cold-start trials PASS (n=10, p50=${p50}ms, p95=${p95}ms)`
      );
      expect(timingsMs.length).toBe(10);
    });
  }

  test("Clear action deletes draft permanently without stale sessionStorage restore", async ({
    page,
  }) => {
    await page.goto("/workspace", { waitUntil: "domcontentloaded" });
    const composer = page.locator("#niptaara-task-composer-input");
    await composer.fill("Quote Mira for 3 posters at ₹1,250 each.");
    await expect(composer).toHaveValue("Quote Mira for 3 posters at ₹1,250 each.");

    await page.getByRole("button", { name: /^Clear$/i }).click();
    await expect(composer).toHaveValue("");
    await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeDisabled();

    // Reloading must NOT resurrect cleared text
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(composer).toHaveValue("");
    await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeDisabled();
  });

  test("Whitespace-only input keeps Sort my tasks disabled and navigation away/back preserves live text", async ({
    page,
  }) => {
    await page.goto("/workspace", { waitUntil: "domcontentloaded" });
    const composer = page.locator("#niptaara-task-composer-input");
    await composer.fill("    \n   ");
    await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeDisabled();

    const realDraft = "Book dentist appointment on 31 December 2026";
    await composer.fill(realDraft);
    await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeEnabled();

    await page.getByRole("link", { name: /^Tasks$/i }).first().click();
    await page.waitForURL(/\/cases$/, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: /^Today$/i }).first().click();
    await page.waitForURL(/\/workspace$/, { waitUntil: "domcontentloaded" });
    await expect(composer).toHaveValue(realDraft);
    await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeEnabled();
  });
});

test("preserves text typed before workspace JavaScript arrives", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/_next/static/chunks/**", async route => {
    await ready;
    await route.continue();
  });
  await page.goto("/workspace", { waitUntil: "commit" });
  const field = page.locator("#niptaara-task-composer-input");
  try {
    await field.fill(HINGLISH_CAPTURE);
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeEnabled();
  await expect(field).toHaveValue(HINGLISH_CAPTURE);
});

test("a failed workspace bundle retries once without losing a typed draft", async ({ page }) => {
  let release!: () => void;
  const typed = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route("**/_next/static/chunks/**", async route => {
    await typed;
    if (/workspace\/page-[^/]+\.js/.test(route.request().url()) && ++attempts === 1) await route.abort();
    else await route.continue();
  });
  await page.goto("/workspace", { waitUntil: "commit" });
  const field = page.locator("#niptaara-task-composer-input");
  try {
    await field.fill(HINGLISH_CAPTURE);
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: /Sort my tasks/i })).toBeEnabled({ timeout: 12000 });
  await expect(field).toHaveValue(HINGLISH_CAPTURE);
  expect(attempts).toBe(2);
});
