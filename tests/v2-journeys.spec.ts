import { expect, test } from "@playwright/test";

test.describe("Niptaara 2.0 Core Journeys (J1–J6)", () => {
  test("J1: Hinglish backlog splits into 5 tasks with due date only on presentation", async ({
    page,
  }) => {
    await page.goto("/workspace");
    const composer = page.locator("#niptaara-task-composer-input");
    await composer.fill(
      "Kal presentation deni hai. Mira ko quotation bhejna hai, bill check karna hai, internship apply karni hai aur dentist ka appointment lena hai."
    );
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.waitForURL("**/assistant");

    await expect(page.getByRole("heading", { name: /I found 5 tasks/i })).toBeVisible();

    const dateInputs = page.locator('input[type="date"]');
    await expect(dateInputs).toHaveCount(5);
    const values = await dateInputs.evaluateAll((els) =>
      els.map((el) => (el as HTMLInputElement).value)
    );
    const nonEmptyDates = values.filter((v) => v.length > 0);
    expect(nonEmptyDates.length).toBe(1);

    await page.getByRole("button", { name: /Save 5 tasks & start chosen/i }).click();
    await page.waitForURL("**/tasks/**");
    await expect(page.locator("#task-title-input")).toBeVisible();
  });

  test("J2: Start rainwater harvesting assignment with 5-slide outline and pause/resume timer", async ({
    page,
  }) => {
    await page.goto("/workspace");
    await page
      .locator("#niptaara-task-composer-input")
      .fill("Tomorrow I need to present on rainwater harvesting. I haven't started.");
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.waitForURL("**/assistant");
    await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
    await page.waitForURL("**/tasks/**");

    await expect(
      page.getByRole("heading", { name: /Write one example from your neighbourhood/i })
    ).toBeVisible();
    await expect(page.getByText(/Editable 5-slide outline/i)).toBeVisible();

    // Start and pause 5-minute timer
    await page.getByRole("button", { name: /Start 5-min timer/i }).click();
    await expect(page.getByRole("button", { name: /^Pause$/i })).toBeVisible();
    await page.waitForTimeout(1100);
    await page.getByRole("button", { name: /^Pause$/i }).click();
    await expect(page.getByRole("button", { name: /Resume timer/i })).toBeVisible();

    // Save learner notes
    await page
      .locator("#study-learner-notes")
      .fill("Our society terrace harvests monsoon water into a borewell recharge pit.");
    await page.getByRole("button", { name: /Save notes & outline/i }).click();
    await expect(page.getByText(/Outline and notes saved/i)).toBeVisible();
  });

  test("J3: Client quotation computes ₹3,500 -> edit qty 4 -> ₹4,750 and clears prior approval", async ({
    page,
  }) => {
    await page.goto("/workspace");
    await page
      .locator("#niptaara-task-composer-input")
      .fill("Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order.");
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.waitForURL("**/assistant");
    await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
    await page.waitForURL("**/tasks/**");

    // Initial paise total: 3 * 1250 - 250 = ₹3,500
    await expect(page.getByTestId("quote-net-total")).toHaveText("₹3,500");
    await expect(page.getByTestId("quote-grand-total")).toHaveText("₹3,500");

    // Unspecified tax prevents accepting as zero-tax until explicitly confirmed
    await expect(
      page.getByRole("button", { name: /Accept draft v/i })
    ).toBeDisabled();

    // Confirm 0% tax, save & accept
    await page.locator("#quote-tax-mode").selectOption("confirmed_zero");
    await page.getByRole("button", { name: /Update quote & regenerate draft/i }).click();
    const acceptBtn = page.getByRole("button", { name: /Accept draft v/i });
    await expect(acceptBtn).toBeEnabled();
    await acceptBtn.click();
    await expect(page.getByText(/Accepted v/i)).toBeVisible();

    // Edit quantity 3 -> 4 => 4 * 1250 - 250 = ₹4,750, invalidating prior approval
    const qtyInput = page.locator('input[type="number"]').first();
    await qtyInput.fill("4");
    await expect(page.getByTestId("quote-grand-total")).toHaveText("₹4,750");
    await page.getByRole("button", { name: /Update quote & regenerate draft/i }).click();

    await expect(page.getByText(/requires review before external handoff/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Accept draft v/i })).toBeVisible();
  });

  test("J4: Bill check blocks export on conflicting total and extracts DEMO-8421 reply", async ({
    page,
  }) => {
    await page.goto("/workspace");
    await page
      .locator("#niptaara-task-composer-input")
      .fill(
        "Check my Airtel broadband bill total ₹4,299 — I dispute ₹2,400 roaming and ₹244.07 add-ons."
      );
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.waitForURL("**/assistant");
    await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
    await page.waitForURL("**/tasks/**");

    await page.getByRole("button", { name: /Load sample telecom bill/i }).click();
    await expect(page.getByText(/Bharti Airtel Limited/i).first()).toBeVisible();
    await expect(page.getByText(/₹2,644.07/).first()).toBeVisible();

    // Trigger conflicting total -> export must be blocked
    await page.locator("#bill-user-claim").fill("My bill total is Rs. 5,299.");
    await page.getByRole("button", { name: /Verify facts & update draft/i }).click();
    await expect(page.getByTestId("bill-export-blocked")).toBeVisible();
    await expect(page.getByRole("button", { name: /Copy dispute draft/i })).toBeDisabled();

    // Deliberately control provider outcomes. A matching amount alone cannot authorize copy.
    const copy = page.getByRole("button", { name: /Copy dispute draft/i });
    const verify = page.getByRole("button", { name: /Verify facts & update draft/i });
    let allow = false;
    await page.route("**/api/v2/bills/verify", (route) => route.fulfill({
      json: allow ? {
        verdict: "AUTO_READY",
        executionPacket: { emailSubject: "Reviewed dispute", emailBody: "Please review the roaming charge." },
        auditResult: { passed: true, modelUsed: "fixture", checks: [], latencyMs: 1 }
      } : { verdict: "CLARIFY_REQUIRED", executionPacket: null, auditResult: null },
    }));
    await page.locator("#bill-user-claim")
      .fill("My bill total is Rs. 4,299. I dispute Rs. 2,400 roaming and Rs. 244.07 add-ons.");
    await verify.click();
    await expect(page.getByText(/More details are needed before finalizing/)).toBeVisible();
    await expect(copy).toBeDisabled();
    allow = true;
    await verify.click();
    await expect(copy).toBeEnabled();
    await expect(page.locator("pre").filter({ hasText: "Please review the roaming charge." })).toBeVisible();
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
      configurable: true, value: { writeText: async (text: string) => sessionStorage.setItem("testCopy", text) }
    }));
    await copy.click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("testCopy")))
      .toBe("Subject: Reviewed dispute\n\nPlease review the roaming charge.");
    await page.locator("#bill-user-claim").fill("My bill total is Rs. 4,299. Please review.");
    await expect(copy).toBeDisabled();
    await expect(page.getByText("Please review the roaming charge.", { exact: true })).toHaveCount(0);
    await verify.click();
    await expect(copy).toBeEnabled();

    // Paste provider acknowledgement -> extract ticket DEMO-8421 & promised date 2026-12-29
    await page
      .locator("#bill-reply-input")
      .fill("Ticket DEMO-8421 registered 26 Dec 2026. Expect an update by 29 Dec 2026.");
    await page.getByRole("button", { name: /Extract ticket & promised date/i }).click();
    await expect(page.getByTestId("bill-ticket-ref")).toHaveText("DEMO-8421");
    await expect(page.getByTestId("bill-promised-date")).toHaveText("2026-12-29");
    await page.getByRole("button", { name: /Confirm ticket & schedule check-in/i }).click();
    await expect(page.getByText(/Confirmed ticket DEMO-8421/i)).toBeVisible();
  });

  test("Document upload accepts the completed extraction response", async ({ page }) => {
    await page.goto("/workspace");
    await page.locator("#niptaara-task-composer-input").fill("Check my Airtel broadband bill total ₹4,299.");
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
    await page.route("**/api/sarvam/doc/start", route => route.fulfill({ json: { jobId: "fixture" } }));
    await page.route("**/api/sarvam/doc/status?*", route => route.fulfill({ json: {
      status: "completed", extracted: {
        providerName: "Test Broadband", documentType: "telecom_bill", billedAmountInr: 4299,
        lineItems: [], escalationEmails: [], rawProvenancePages: [1]
      }
    }}));
    await expect(page.getByRole("button", { name: /Upload bill/i })).toBeVisible();
    await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles("public/samples/sample-telecom-bill.pdf");
    await expect(page.getByText(/Test Broadband.*sample-telecom-bill.pdf/).first()).toBeVisible({ timeout: 12000 });
    await expect(page.getByRole("button", { name: /Copy dispute draft/i })).toBeDisabled();
  });

  test("J5: Rehearse difficult conversation across 3 turns with concrete feedback", async ({
    page,
  }) => {
    await page.goto("/workspace");
    await page
      .locator("#niptaara-task-composer-input")
      .fill("Practise a customer call to explain a revised timeline.");
    await page.getByRole("button", { name: /Sort my tasks/i }).click();
    await page.waitForURL("**/assistant");
    await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
    await page.waitForURL("**/tasks/**");

    for (let turn = 1; turn <= 3; turn += 1) {
      await page
        .locator("#rehearsal-turn-input")
        .fill(
          turn === 1
            ? "Sorry to bother you, I wanted to share an update on our poster delivery schedule."
            : turn === 2
              ? "We can deliver the first batch on Thursday and the remainder on Monday without extra cost."
              : "Let us confirm Thursday 5 PM by email today so both teams are aligned."
        );
      await page.getByRole("button", { name: new RegExp(`Submit Turn ${turn}`, "i") }).click();
      await expect(page.getByText(`Turn ${turn} · Text`)).toBeVisible();
    }

    await expect(page.getByText(/3\/3 turns/i)).toBeVisible();
    await expect(page.locator("#rehearsal-opening")).not.toHaveValue("");
    await page.getByRole("button", { name: /Accept rehearsal summary/i }).click();
  });

  test("J6: Three-session private-to-shared isolation, invite acceptance, outsider 404, and member removal", async ({
    browser,
    baseURL,
  }) => {
    const suffix = Date.now().toString(36);
    const reqEmail = `requester_${suffix}@example.com`;
    const riyaEmail = `riya_${suffix}@example.com`;
    const outsiderEmail = `outsider_${suffix}@example.com`;

    const reqCtx = await browser.newContext({ baseURL });
    const riyaCtx = await browser.newContext({ baseURL });
    const outCtx = await browser.newContext({ baseURL });

    try {
      const reqPage = await reqCtx.newPage();
      const riyaPage = await riyaCtx.newPage();
      const outPage = await outCtx.newPage();

      // 1. Requester registers & splits 2 tasks privately
      await reqPage.goto("/auth");
      await reqPage.getByRole("button", { name: /Create account/i }).click();
      await reqPage.locator("#auth-name").fill("Aarav");
      await reqPage.locator("#auth-email").fill(reqEmail);
      await reqPage.locator("#auth-password").fill("secret-pass");
      await reqPage.getByRole("button", { name: /^Create account$/i }).last().click();
      await reqPage.waitForURL("**/workspace");

      await reqPage
        .locator("#niptaara-task-composer-input")
        .fill("Ask Riya to prepare our meeting agenda and remind me to call the bank.");
      await reqPage.getByRole("button", { name: /Sort my tasks/i }).click();
      await reqPage.waitForURL("**/assistant");
      await expect(reqPage.getByRole("heading", { name: /I found 2 tasks/i })).toBeVisible();
      await reqPage.getByRole("button", { name: /Save 2 tasks & start chosen/i }).click();
      await reqPage.waitForURL("**/tasks/**");

      // Ensure we are on the meeting agenda task (or switch via /cases if bank opened first)
      const firstTitle = await reqPage.locator("#task-title-input").inputValue();
      if (!/agenda|meeting/i.test(firstTitle)) {
        await reqPage.goto("/cases");
        await reqPage.getByRole("link", { name: /agenda|meeting/i }).first().click();
        await reqPage.waitForURL("**/tasks/**");
      }

      // 2. Share ONLY the meeting agenda task to a new Work space for Riya
      await reqPage.getByRole("button", { name: /Share task/i }).click();
      await reqPage.locator("#new-space-name").fill(`Team Work ${suffix}`);
      await reqPage.locator("#share-assignee-name").fill("Riya");
      await reqPage.locator("#share-assignee-email").fill(riyaEmail);
      await reqPage.getByRole("button", { name: /Share selected fields/i }).click();

      const inviteInput = reqPage.locator("#share-invite-link");
      await expect(inviteInput).toBeVisible();
      const inviteUrl = await inviteInput.inputValue();
      expect(inviteUrl).toContain("/invite/");
      const invitePath = new URL(inviteUrl).pathname;

      // 3. Riya signs up & accepts invite in isolated context
      await riyaPage.goto(`/auth?returnTo=${encodeURIComponent(invitePath)}`);
      await riyaPage.getByRole("button", { name: /Create account/i }).click();
      await riyaPage.locator("#auth-name").fill("Riya");
      await riyaPage.locator("#auth-email").fill(riyaEmail);
      await riyaPage.locator("#auth-password").fill("riya-pass");
      await riyaPage.getByRole("button", { name: /^Create account$/i }).last().click();
      await riyaPage.waitForURL(`**${invitePath}`);

      await riyaPage.getByRole("button", { name: /Accept invitation/i }).click();
      await riyaPage.waitForURL("**/spaces/**");
      const sharedSpaceUrl = new URL(riyaPage.url()).pathname;

      // Verify Riya sees ONLY the meeting agenda and NEVER "call the bank"
      await expect(riyaPage.getByText(/agenda/i).first()).toBeVisible();
      await expect(riyaPage.getByText(/call the bank/i)).toHaveCount(0);

      // Riya opens shared task and accepts responsibility
      await riyaPage.getByRole("link", { name: /^Open$/i }).first().click();
      await riyaPage.waitForURL("**/tasks/**");
      const sharedTaskPath = new URL(riyaPage.url()).pathname;
      await expect(riyaPage.getByText(/call the bank/i)).toHaveCount(0);
      await riyaPage.getByRole("button", { name: /Accept task/i }).click();
      await expect(riyaPage.getByText(/Request review/i)).toBeVisible();

      // 4. Outsider cannot access the shared Space or shared task (neutral unavailable)
      await outPage.goto("/auth");
      await outPage.getByRole("button", { name: /Create account/i }).click();
      await outPage.locator("#auth-name").fill("Outsider");
      await outPage.locator("#auth-email").fill(outsiderEmail);
      await outPage.locator("#auth-password").fill("out-pass");
      await outPage.getByRole("button", { name: /^Create account$/i }).last().click();
      await outPage.waitForURL("**/workspace");

      await outPage.goto(sharedSpaceUrl);
      await expect(outPage.getByTestId("space-not-found")).toBeVisible();
      await outPage.goto(sharedTaskPath);
      await expect(outPage.getByTestId("task-not-found")).toBeVisible();

      // 5. Requester removes Riya from Space -> Riya's access is immediately revoked
      await reqPage.goto(sharedSpaceUrl);
      await reqPage.getByRole("button", { name: /^Remove$/i }).click();
      await expect(reqPage.getByText(/Removed Riya/i)).toBeVisible();

      await riyaPage.goto(sharedSpaceUrl);
      await expect(riyaPage.getByTestId("space-not-found")).toBeVisible();
      await riyaPage.goto(sharedTaskPath);
      await expect(riyaPage.getByTestId("task-not-found")).toBeVisible();
    } finally {
      await Promise.allSettled([reqCtx.close(), riyaCtx.close(), outCtx.close()]);
    }
  });
});
