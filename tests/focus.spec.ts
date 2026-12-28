import {test,expect} from "@playwright/test";

test("examples stay within the small screen and close on Escape",async({page})=>{
 await page.goto("/workspace");
 for (const width of [320,390,519,520,768,360]) {
   await page.setViewportSize({width,height:740});
   const space=await page.getByLabel("Active space",{exact:true}).boundingBox();
   const language=await page.getByLabel("Interface language",{exact:true}).boundingBox();
   expect(space!.width).toBeGreaterThan(70);
   expect(space!.x+space!.width).toBeLessThan(language!.x);
   expect(language!.x+language!.width).toBeLessThanOrEqual(width);
 }
 await page.getByRole("button",{name:/Try an example/i}).click();
 const menu=page.getByRole("menu");
 await expect(menu).toBeVisible();
 const box=await menu.boundingBox();
 await expect.poll(async()=>{const r=await menu.boundingBox();return r!.y+r!.height}).toBeLessThanOrEqual(740);
 expect(box!.x).toBeGreaterThanOrEqual(0);
 expect(box!.x+box!.width).toBeLessThanOrEqual(360);
 await page.keyboard.press("Escape");
 await expect(menu).toBeHidden();
});
for(const guest of [true,false])test("resume after reload as "+(guest?"guest":"member"),async({page})=>{
 if(guest){
 await page.goto("/settings");
 await page.getByRole("button",{name:"Enable device storage"}).click();
 await expect(page.getByRole("button",{name:"Turn off device storage"})).toBeVisible();
 await page.goto("/workspace");
 }else{
 await page.goto("/auth");
 await page.getByRole("button",{name:/Create account/i}).click();
 await page.locator("#auth-name").fill("Mira");
 await page.locator("#auth-email").fill("focus"+Date.now()+"@example.com");
 await page.locator("#auth-password").fill("test-only-focus");
 await page.getByRole("button",{name:/^Create account$/i}).last().click();
 await page.waitForURL("**/workspace");
 }
 await page.locator("#niptaara-task-composer-input").fill("Collect a parcel.");
 await page.getByRole("button",{name:/Sort my tasks/i}).click();
 await page.getByRole("button",{name:/Save 1 task/}).click();
 await page.waitForURL("**/tasks/**");
 await page.getByRole("link",{name:/^Today$/}).first().click();
 const region=page.getByRole("region",{name:"One thing now"});
 const click=(name:RegExp)=>region.getByRole("button",{name}).click();
 await click(/^2 min$/);
 await click(/Start 02:00/);
 await click(/Pause/);
 await click(/Resume/);
 await click(/I did this step/);
 await expect(region).toContainText("Saved.");
 await page.reload();
 await expect(region).toContainText("Find the pickup reference");
 await expect(region).toContainText("1 of 3 steps");
 await page.goto("/cases");
 await page.getByLabel(/Select Collect a parcel/i).first().click();
 await page.getByRole("button",{name:/Snooze to tomorrow/}).click();
 await expect(page.getByText(/Snoozed until/i).first()).toBeVisible();
 await page.goto("/workspace");
 await expect(page.locator("#niptaara-task-composer-input")).toBeVisible();
 await expect(region).toHaveCount(0);
 await expect(page.getByText(/Collect a parcel/i)).toHaveCount(0);
});
