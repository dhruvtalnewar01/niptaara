import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Guest data only. No outbound email.
async function openQuote(page: Page) {
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await page.locator("#niptaara-task-composer-input").fill(
    "Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order."
  );
  await page.getByRole("button", { name: /Sort my tasks/i }).click();
  await page.getByRole("button", { name: /Save 1 task & start chosen/i }).click();
  await expect(page.getByTestId("quote-grand-total")).toHaveText("₹3,500");
}
async function download(page: Page, label: RegExp) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label }).first().click();
  return readFile(await (await pending).path(), "utf8");
}
test("client copy requires current approval and exports the visible total", async ({ page }) => {
  await openQuote(page);
  const button = (name: RegExp) => page.getByRole("button", { name });
  const save = button(/Update quote & regenerate draft/i);
  const approve = button(/Accept draft v/i);
  const html = button(/Download HTML/i);
  await page.locator("#quote-tax-mode").selectOption("confirmed_zero");
  await save.click();
  await approve.click();
  await expect(page.getByText(/Accepted v/i).first()).toBeVisible();
  expect(await download(page, /Download HTML/i)).toContain("₹3,500");
  await page.locator('input[type="number"]').first().fill("4");
  await expect(page.getByTestId("quote-grand-total")).toHaveText("₹4,750");
  await expect(html).toBeDisabled();
  await save.click();
  await expect(approve).toBeEnabled();
  await expect(html).toBeDisabled();
  await approve.click();
  await expect(html).toBeEnabled();
  const text = await download(page, /Download HTML/i);
  expect(text).toContain("₹4,750");
  expect(text).not.toContain("₹3,500");
});
test("weekly quote reminder preserves the selected Indian time and task", async ({ page }) => {
  await openQuote(page);
  await page.getByRole("link", {name:/Follow-ups/i}).first().click();
  const form = page.locator("form").filter({has:page.locator("input[type=time]")});
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10);
  await form.locator("input[type=date]").fill(date);
  await form.locator("select").last().selectOption("weekly");
  await form.locator("input[type=time]").fill("17:30");
  await form.locator("button[type=submit]").click();
  const file = (await download(page, /\.ics/)).replace(/\r?\n[ \t]/g,"");
  const day = date.replaceAll("-", "");
  const starts = file.split(/\r?\n/).filter(x => x.startsWith("DTSTART") && x.includes(day));
  expect(starts).toHaveLength(1);
  expect(["DTSTART:"+day+"T120000Z", "DTSTART;TZID=Asia/Kolkata:"+day+"T173000"]).toContain(starts[0]);
  expect(file).toMatch(/^RRULE:.*FREQ=WEEKLY/m);
  expect(file).toContain("TRIGGER:PT0S");
  expect(file).toMatch(/SUMMARY:.*Mira/i);
  expect(file).not.toMatch(/Service Provider dispute|Statutory Escalation Tracker/i);
});
