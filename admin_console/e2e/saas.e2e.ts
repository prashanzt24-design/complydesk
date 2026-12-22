/**
 * The whole customer journey on the practice server: website, sign-up, email
 * confirmation, demo, limits, buying, invoice; then the owner's side: settings,
 * recording a payment, pausing. Payments use practice mode (no Razorpay).
 */
import { expect, Page, test } from "@playwright/test";

const run = Date.now().toString(36);
const EMAIL = `ravi-${run}@shah.test`;
const ORG = `Shah Castings ${run}`;
const PASSWORD = "Castings2026";
const SHOTS = "test-results/saas";

test.describe.configure({ mode: "serial" });

function field(page: Page, label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByLabel(new RegExp(`^${escaped}( \\*)?$`));
}
async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await field(page, "Email").fill(email);
  await field(page, "Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

test("the website shows the plans and the pages Razorpay asks for", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Never miss a labour law due date");
  await expect(page.getByText("₹20,000")).toBeVisible();
  await expect(page.getByText("₹35,000")).toBeVisible();
  await shot(page, "1-website");
  await page.getByRole("button", { name: "Monthly" }).click();
  await expect(page.getByText("₹2,000")).toBeVisible();
  await expect(page.getByText("₹3,500")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "1b-website-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const [path, title] of [["/about", "About us"], ["/contact", "Contact us"], ["/terms", "Terms and conditions"], ["/privacy", "Privacy policy"], ["/refunds", "Cancellation and refunds"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }
});

test("a visitor signs up, confirms the email and starts the demo", async ({ page, request }) => {
  await page.goto("/signup");
  await field(page, "Your name").fill("Ravi Shah");
  await field(page, "Work email").fill(EMAIL);
  await field(page, "Password").fill(PASSWORD);
  await page.getByLabel(/I accept/).check();
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  await page.getByRole("button", { name: "I have confirmed it" }).click();
  await expect(page.getByText("Not confirmed yet")).toBeVisible();

  const { oobCodes } = await (await request.get("http://127.0.0.1:9099/emulator/v1/projects/demo-complydesk/oobCodes")).json();
  const { oobCode } = oobCodes.filter((c: { email: string }) => c.email === EMAIL).pop();
  const emailed = await page.context().newPage();
  await emailed.goto(`/set-password?mode=verifyEmail&oobCode=${encodeURIComponent(oobCode)}`);
  await expect(emailed.getByText("Your email is confirmed")).toBeVisible();
  await emailed.close();
  await expect(page.getByRole("heading", { name: "Tell us about your organisation" })).toBeVisible();
  await field(page, "Phone").fill("+91 98250 12345");
  await field(page, "Organisation name").fill(ORG);
  await field(page, "Company type").selectOption({ index: 1 });
  await field(page, "State").selectOption({ label: "Gujarat" });
  await field(page, "Factory or site name").fill("Rajkot plant");
  await field(page, "Employees").fill("150");
  await shot(page, "2-organisation");
  await page.getByRole("button", { name: "Start my free demo" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Your free demo ends in 13 days")).toBeVisible();
  await expect(page.getByRole("link", { name: "Compliance templates" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "My business" })).toHaveCount(0);

  // The law list for a Gujarat factory is ready to generate.
  await page.getByRole("link", { name: "Recommendations" }).click();
  await page.getByRole("button", { name: /Generate|Find|Check/ }).first().click();
  await page.getByPlaceholder("Search").fill("FACTORY-LICENCE");
  await expect(page.getByRole("cell", { name: "GJ-FACTORY-LICENCE" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "MH-FACTORY-LICENCE" })).toHaveCount(0);
  await page.getByPlaceholder("Search").fill("");
  await shot(page, "3-law-list");
});

test("the demo limit stops a third user, and buying a plan lifts it", async ({ page }) => {
  await signIn(page, EMAIL, PASSWORD);
  const add = async (name: string) => {
    await page.getByRole("button", { name: "Add user" }).click();
    await field(page, "Email").fill(`${name.toLowerCase()}-${run}@shah.test`);
    await field(page, "Name").fill(name);
    await page.getByLabel("Checker", { exact: true }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  };
  await page.getByRole("link", { name: "Users and roles" }).click();
  await add("Second");
  await expect(page.getByText("Second was added")).toBeVisible();
  await add("Third");
  await expect(page.getByText(/Free demo plan includes 2 users/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("link", { name: "Plan and billing" }).click();
  await expect(page.getByText("2 of 2 users")).toBeVisible();
  await page.getByRole("button", { name: "Monthly" }).click();
  await page.getByRole("button", { name: "Pay ₹2,000" }).click();
  await page.getByRole("button", { name: "Pay ₹2,000 (practice)" }).click();
  await expect(page.getByText("Payment received. Your plan is on.")).toBeVisible();
  await expect(page.getByText(/Your Standard plan renews automatically/)).toBeVisible();
  await shot(page, "4-plan-and-billing");
  await page.getByRole("button", { name: "Stop automatic renewal" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stop renewal" }).click();
  await expect(page.getByText("Automatic renewal is off.")).toBeVisible();
  await page.getByRole("link", { name: "Users and roles" }).click();
  await add("Third");
  await expect(page.getByText("Third was added")).toBeVisible();

  await page.getByRole("link", { name: "Plan and billing" }).click();
  await page.getByRole("link", { name: /^CD\// }).first().click();
  await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();
  await expect(page.locator(".invoice").getByText(ORG)).toBeVisible();
});

test("the owner sees the business, turns on GST and records a payment", async ({ page }) => {
  await signIn(page, "super@demo.local", "Demo@12345");
  await expect(page.getByRole("heading", { name: "My business" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Prices and settings" }).click();
  await field(page, "Business name").fill("Demo Compliance Services");
  await field(page, "Address").fill("12 Sample Road, Rajkot");
  await field(page, "State").selectOption({ label: "Gujarat" });
  await field(page, "GSTIN").fill("24ABCDE1234F1Z5");
  await field(page, "Support email").fill("help@example.com");
  await page.getByLabel(/Charge GST/).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "6-prices-and-settings");

  await page.getByRole("navigation").getByRole("link", { name: "Customers" }).click();
  await page.getByRole("cell", { name: ORG }).click();
  await page.getByRole("button", { name: "Record a payment" }).click();
  await field(page, "Plan").selectOption({ label: "Full" });
  await field(page, "For").selectOption({ label: "One year" });
  await expect(field(page, "Amount received, ₹ (with GST)")).toHaveValue("41300");
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByText("Full, yearly").first()).toBeVisible();
  await shot(page, "7-customer");
  await page.getByRole("link", { name: /^CD\// }).first().click();
  await expect(page.getByRole("heading", { name: "Tax invoice" })).toBeVisible();
  await expect(page.getByText("CGST 9%")).toBeVisible();
  await shot(page, "8-invoice");
  await page.getByRole("navigation").getByRole("link", { name: "Payments" }).click();
  await expect(page.getByRole("cell", { name: ORG }).first()).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "My business" }).click();
  await expect(page.getByRole("button", { name: /1\s*Paying customers/ })).toBeVisible();
  await shot(page, "5-my-business");
});

test("a paused customer is locked out but keeps billing and data", async ({ page, browser }) => {
  await signIn(page, "super@demo.local", "Demo@12345");
  await page.getByRole("navigation").getByRole("link", { name: "Customers" }).click();
  await page.getByRole("cell", { name: ORG }).click();
  const pause = async (button: string, confirm: string) => {
    await page.getByRole("button", { name: button }).click();
    await page.getByRole("dialog").getByRole("textbox").fill("test");
    await page.getByRole("dialog").getByRole("button", { name: confirm }).click();
  };
  await pause("Pause access", "Pause");
  await expect(page.getByText("Access is paused.")).toBeVisible();

  const customer = await (await browser.newContext({ baseURL: "http://127.0.0.1:5173" })).newPage();
  await signIn(customer, EMAIL, PASSWORD);
  await expect(customer.getByText("This company's ComplyDesk access has ended")).toBeVisible();
  await expect(customer.getByRole("link", { name: "Obligations" })).toHaveCount(0);
  await pause("Let them back in", "Allow access");
  await customer.reload();
  await expect(customer.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  // On the Full plan the customer can add a second company alone.
  await customer.getByRole("link", { name: "Company management" }).click();
  await expect(customer.getByRole("button", { name: "Add another company" })).toBeVisible();
});
