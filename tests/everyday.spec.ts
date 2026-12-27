import { test, expect, type Page } from "@playwright/test";

async function create(page: Page, text: string) {
  await page.goto("/workspace", {waitUntil:"domcontentloaded"});
  await page.locator("#niptaara-task-composer-input").fill(text);
  await page.getByRole("button", {name:/Sort my tasks/i}).click();
  await page.getByRole("button", {name:/Save 1 task & start chosen/i}).click();
  await expect(page).toHaveURL(/\/tasks\//);
}

test("shopping list remembers what is already in the basket", async ({page}) => {
  await page.goto("/settings");
  await page.getByRole("button",{name:"Enable device storage"}).click();
  await expect(page.getByRole("button",{name:"Turn off device storage"})).toBeVisible();
  await create(page, "Buy milk, rice and eggs.");
  const milk = page.getByRole("checkbox", {name:"Get milk"});
  await milk.check();
  await page.locator("#general-notes").fill("Use a cloth bag");
  const save = page.getByRole("button", {name:/Save plan & refresh draft/i});
  await save.click();
  await expect(save).toBeEnabled();
  await page.reload();
  await expect(milk).toBeChecked();
  await expect(page.getByRole("checkbox", {name:"Get rice"})).not.toBeChecked();
  await expect(page.locator("#general-notes")).toHaveValue("Use a cloth bag");
});

test("family call suggests a weekly time without creating an alarm", async ({page}) => {
  await create(page,"Remind me to call Mum every Sunday at 5 pm.");
  await page.getByRole("link", {name:/Follow-ups/i}).first().click();
  await expect(page.getByLabel("Reminder time")).toHaveValue("17:00");
  await expect(page.locator("form select").last()).toHaveValue("weekly");
  await expect(page.getByRole("button",{name:/\.ics/})).toHaveCount(0);
});

test("mixed everyday example opens four tasks for review on mobile", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/workspace");
  await page.getByRole("button",{name:/Try an example/i}).click();
  await page.getByRole("menuitem",{name:/Make time for everyday things/i}).click();
  await page.getByRole("button",{name:/Sort my tasks/i}).click();
  await expect(page.getByRole("button",{name:/Save 4 tasks/i})).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a private trip plan starts with packing details and expires on reload", async ({page}) => {
  await create(page, "Pack for my trip.");
  await page.getByRole("button",{name:"Help me start",exact:true}).click();
  await expect(page.getByText("Check the departure date, destination and booking details",{exact:true}).first()).toBeVisible();
  await expect(page.getByText(/Editable 3-step outline/)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("task-not-found")).toBeVisible();
});
