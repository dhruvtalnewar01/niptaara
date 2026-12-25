import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

const ROUTES = ["/", "/workspace", "/cases", "/evals"] as const;

function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const loc = msg.location()?.url;
      consoleErrors.push(loc ? `${msg.text()} (${loc})` : msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, pageErrors };
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth}`
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

for (const vp of VIEWPORTS) {
  test.describe(`Viewport ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const route of ROUTES) {
      test(`route ${route} renders without console/page errors or horizontal overflow`, async ({
        page,
      }) => {
        const { consoleErrors, pageErrors } = attachErrorCollectors(page);
        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(response?.status(), `Unexpected HTTP status on ${route}`).toBeLessThan(400);

        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
        await assertNoHorizontalOverflow(page);

        if (route === "/") {
          const video = page.locator("video.bg-video");
          await expect(video).toHaveCount(1);

          const videoBox = await video.boundingBox();
          expect(videoBox).not.toBeNull();
          expect(videoBox!.width).toBeGreaterThan(0);
          expect(videoBox!.height).toBeGreaterThan(0);

          const videoSrc = await video.evaluate((el) => {
            const v = el as HTMLVideoElement;
            const sourceEl = v.querySelector("source");
            return v.getAttribute("src") ?? sourceEl?.getAttribute("src") ?? v.currentSrc ?? "";
          });
          expect(videoSrc).toContain("d8j0ntlcm91z4.cloudfront.net");

          await expect(page.getByText("Admin Tasks")).toBeVisible();
          await expect(page.getByText("Cleared In Minutes")).toBeVisible();
          await expect(page.getByRole("link", { name: /Open Workspace/i })).toBeVisible();

          if (vp.name === "mobile") {
            const menuToggle = page
              .locator(
                'button[aria-label*="menu" i], button[aria-expanded], button.burger, button.menu-btn, header button:visible'
              )
              .first();
            await expect(menuToggle).toBeVisible();
            await menuToggle.click();

            const drawerWorkspaceLink = page
              .locator('a[href="/workspace"]:visible')
              .filter({ hasText: /Workspace|Launch App/i })
              .first();
            await expect(drawerWorkspaceLink).toBeVisible();

            await page.keyboard.press("Escape");
            await expect(page.locator("#niptaara-mobile-sheet")).toHaveCount(0);
          }
        }

        if (route === "/workspace") {
          await expect(page.locator("h1").first()).toBeVisible();
          await expect(page.locator('input[type="file"]').first()).toBeAttached();
          await expect(page.locator("textarea").first()).toBeVisible();
          await expect(
            page.getByRole("button", { name: /Verify & Run Risk Gate/i })
          ).toBeVisible();
          await expect(
            page.getByRole("button", { name: /Telecom Overcharge|AUTO_READY/i }).first()
          ).toBeVisible();
        }

        if (route === "/cases") {
          await expect(page.locator("h1").first()).toBeVisible();
          await expect(
            page.getByRole("link", { name: /Start New Case/i }).first()
          ).toBeVisible();
        }

        if (route === "/evals") {
          await expect(page.locator("h1").first()).toBeVisible();
          await expect(
            page.getByRole("button", { name: /Deterministic/i }).first()
          ).toBeVisible();
          await expect(
            page.getByRole("button", { name: /Language|Smoke/i }).first()
          ).toBeVisible();
        }

        expect(consoleErrors, `Console errors on ${route}`).toEqual([]);
        expect(pageErrors, `Uncaught page errors on ${route}`).toEqual([]);
      });
    }
  });
}
