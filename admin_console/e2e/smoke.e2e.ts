/**
 * Admin console smoke test against the Firebase emulators, seeded with
 * `npm run seed:demo` (backend/functions). Run with `npm run e2e:emulators`.
 *
 * Walks the core administrative journey: access control at sign-in, the
 * dashboard, proposing a compliance definition, maker–checker approval of that
 * definition by a second administrator, obligation generation and the audit
 * trail. The steps share one database, so they run in order.
 */
import { expect, Page, test } from "@playwright/test";

const PASSWORD = "Demo@12345";
const COMPANY = "Acme Industries";
// Unique per run so the test can be repeated against the same emulators.
const CODE = `E2E-PT-${Date.now().toString(36).toUpperCase()}`;
const TITLE = `Professional tax monthly return ${CODE}`;
/** Set once the definition is created; later steps use it. */
let definitionId = "";

test.describe.configure({ mode: "serial" });

/** A form field by its label; required fields show the label followed by " *". */
function field(page: Page, label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByLabel(new RegExp(`^${escaped}( \\*)?$`));
}

async function signIn(page: Page, who: string) {
  await page.goto("/login");
  await field(page, "Email").fill(`${who}@demo.local`);
  await field(page, "Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function signInAsAdmin(page: Page, who: string) {
  await signIn(page, who);
  const company = field(page, "Company");
  await expect(company).toBeVisible();
  await company.selectOption({ label: COMPANY });
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
}

/** Opens the definition created by this run from the definitions list. */
async function openDefinition(page: Page) {
  await page.goto("/definitions");
  await page.getByText(TITLE).first().click();
  await expect(page.getByText(CODE).first()).toBeVisible();
}

test("a Maker is refused access to the console", async ({ page }) => {
  await signIn(page, "maker");
  await expect(page.getByRole("heading", { name: "No administrator access" })).toBeVisible();
  await signOut(page);
});

test("a Company Admin sees the dashboard but not Super Admin pages", async ({ page }) => {
  await signInAsAdmin(page, "admin1");
  await page.goto("/config/lookups");
  await expect(page.getByText("Only a Super Admin can open this page.")).toBeVisible();
});

test("a Company Admin proposes a definition, which waits for approval", async ({ page }) => {
  await signInAsAdmin(page, "admin1");
  await page.goto("/definitions/new");

  await field(page, "Compliance code").fill(CODE);
  await field(page, "Title").fill(TITLE);
  await field(page, "Compliance type").selectOption({ label: "Return / Filing" });
  await field(page, "Act").fill("Maharashtra State Tax on Professions, Trades, Callings and Employments Act, 1975");
  await field(page, "Frequency").selectOption({ label: "Monthly" });
  await field(page, "Criticality").selectOption({ label: "High" });
  await page.getByRole("group", { name: "Accepted evidence file types" }).getByLabel("PDF", { exact: true }).check();
  await page.getByRole("button", { name: "Save for approval" }).first().click();

  await expect(page.getByRole("heading", { name: "Pending version v1" })).toBeVisible();
  definitionId = new URL(page.url()).pathname.split("/").pop() ?? "";
  expect(definitionId).not.toBe("new");
});

test("the proposer cannot approve their own definition, and is told why", async ({ page }) => {
  await signInAsAdmin(page, "admin1");
  await openDefinition(page);

  await page.getByRole("button", { name: "Approve" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Approve" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "another administrator must approve" })).toBeVisible();
  await expect(page.getByText("Version approved.")).toHaveCount(0);
  await page.goto("/definitions");
  await page.getByText(TITLE).first().click();
  await expect(page.getByRole("heading", { name: "Pending version v1" })).toBeVisible();
});

test("a second Company Admin approves the definition", async ({ page }) => {
  await signInAsAdmin(page, "admin2");
  await openDefinition(page);

  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();

  await expect(page.getByText("Version approved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pending version v1" })).toHaveCount(0);
});

test("generating obligations creates them from the approved definition", async ({ page }) => {
  await signInAsAdmin(page, "admin2");
  await page.goto("/rules");
  await page.getByRole("button", { name: "Generate obligations" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Generation finished: [1-9]\d* new obligation/ })).toBeVisible();

  // Running it again creates nothing new: generation is idempotent.
  await page.getByRole("button", { name: "Generate obligations" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Generation finished: 0 new obligation(s)" })).toBeVisible();
});

test("the audit log records the proposal and the approval", async ({ page }) => {
  await signInAsAdmin(page, "admin1");
  await page.goto("/audit");
  // Only this run's definition, so entries from the demo seed cannot satisfy the test.
  await field(page, "Record ID").fill(definitionId);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("cell", { name: "DEFINITION_CREATED", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "DEFINITION_VERSION_APPROVED", exact: true })).toBeVisible();
});

test("a Super Admin lists the factory compliance master state-wise", async ({ page }) => {
  // seed:demo loads the built-in factory library.
  await signIn(page, "super");
  // Navigate in-app: the session is not kept across a full page load.
  await page.getByRole("link", { name: "Compliance templates" }).click();
  await expect(page.getByRole("heading", { name: "Compliance templates" })).toBeVisible();
  const search = page.getByPlaceholder("Search");
  await search.fill("FACTORY-LICENCE");
  await expect(page.getByRole("cell", { name: "GJ-FACTORY-LICENCE" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "MH-FACTORY-LICENCE" })).toBeVisible();

  // Gujarat shows the central items plus Gujarat's own, and nothing from Maharashtra.
  await field(page, "State").selectOption({ label: "Gujarat (with central)" });
  await expect(page.getByRole("cell", { name: "GJ-FACTORY-LICENCE" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "MH-FACTORY-LICENCE" })).toHaveCount(0);
  await search.fill("");
  await expect(page.getByText("36 records")).toBeVisible();
  await page.screenshot({ path: "test-results/templates-gujarat.png", fullPage: true });

  await field(page, "State").selectOption({ label: "Maharashtra (with central)" });
  await search.fill("MH-FIRE");
  await expect(page.getByRole("cell", { name: "MH-FIRE-FORM-B" })).toBeVisible();

  // Loading again keeps everything and reports it.
  await page.getByRole("button", { name: "Load factory library" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Load library" }).click();
  await expect(page.getByText(/0 templates and 0 references added/)).toBeVisible();

  await page.getByRole("link", { name: "Statutory references" }).click();
  await expect(page.getByRole("heading", { name: "Statutory references" })).toBeVisible();
  await expect(page.getByText("39 records")).toBeVisible();
  await field(page, "State").selectOption({ label: "Maharashtra (with central)" });
  await page.getByPlaceholder("Search").fill("Welfare Fund");
  await expect(page.getByRole("cell", { name: "Maharashtra Labour Welfare Fund Act, 1953" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Gujarat Labour Welfare Fund Act, 1953" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/references-maharashtra.png", fullPage: true });
});
