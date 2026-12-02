// ครบวงจร: อัปโหลดสื่อ (sha256/ขนาดภาพอ่านในเบราว์เซอร์) → สร้างแคมเปญ → พื้นที่ + สื่อ → ส่ง → ผู้อนุมัติกดอนุมัติ
// → ขึ้นในหน้าตัวอย่างจอในรถ → ประวัติในหน้าแคมเปญ · ไฟล์เก็บที่ .dev-storage (ไม่ต่อ R2)
import { expect, test } from "@playwright/test";
import { formAlert, pageAs, pick, section, solidPng, uniq } from "./helpers";

test.describe.configure({ mode: "serial" });

const fileName = `${uniq("e2e-banner").replace(" ", "-")}.png`;
const campaignName = uniq("E2E คอนเทนต์โครงการ");
let campaignUrl = "";

test("อัปโหลดภาพเข้าคลังสื่อของผู้ลงโฆษณาโครงการ → พร้อมใช้", async ({ page }) => {
  await page.goto("/advertisers");
  await page.getByRole("link", { name: "จุฬาลงกรณ์มหาวิทยาลัย", exact: true }).first().click();
  await expect(page).toHaveURL(/\/advertisers\/[0-9a-f-]{36}$/);
  await page.locator("#media-file").setInputFiles({ name: fileName, mimeType: "image/png", buffer: solidPng() });
  const row = page.getByRole("row").filter({ hasText: fileName });
  await expect(row).toContainText("พร้อมใช้");
  await expect(row).toContainText("1280×720");
});

test("ภาพผิดสเปก → แจ้งเตือนในเบราว์เซอร์ ไม่อัปโหลด", async ({ page }) => {
  await page.goto("/advertisers");
  await page.getByRole("link", { name: "จุฬาลงกรณ์มหาวิทยาลัย", exact: true }).first().click();
  await page.locator("#media-file").setInputFiles({ name: "tiny.png", mimeType: "image/png", buffer: solidPng(320, 240) });
  await expect(formAlert(page)).toContainText("16:9");
  await expect(page.getByRole("row").filter({ hasText: "tiny.png" })).toHaveCount(0);
});

test("สร้างแคมเปญคอนเทนต์โครงการ + พื้นที่ + สื่อ แล้วส่งขออนุมัติ", async ({ page }) => {
  await page.goto("/campaigns/new");
  await page.getByLabel("ชื่อแคมเปญ").fill(campaignName);
  await pick(page, "ประเภท", "คอนเทนต์โครงการ");
  await pick(page, "โครงการเจ้าของ", "(CU)");
  await page.getByRole("button", { name: "สร้างร่าง" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[0-9a-f-]{36}$/);
  campaignUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: campaignName })).toBeVisible();

  const targets = section(page, "พื้นที่แสดง");
  await pick(targets, "โครงการ", "(CU)");
  await targets.getByRole("button", { name: "เพิ่มพื้นที่" }).click();
  await expect(targets).toContainText("ทั้งโครงการ");

  const creatives = section(page, "สื่อที่เล่น");
  await pick(creatives, "สื่อจากคลัง", fileName);
  await creatives.getByRole("button", { name: "เพิ่มสื่อ" }).click();
  await expect(creatives).toContainText(fileName);

  await page.getByRole("button", { name: "ส่งขออนุมัติ" }).click();
  await expect(page.getByText("รออนุมัติ", { exact: true })).toBeVisible();
});

test("ผู้อนุมัติกดอนุมัติ → อนุมัติแล้ว", async ({ browser }) => {
  const page = await pageAs(browser, "approver");
  await page.goto(campaignUrl);
  await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
  await expect(page.getByText("อนุมัติแล้ว", { exact: true })).toBeVisible();
  await page.context().close();
});

test("ขึ้นในหน้าตัวอย่างจอในรถของโครงการ", async ({ page }) => {
  await page.goto("/projects/CU/preview");
  await expect(page.getByText(/วันนี้ขึ้น 1 รายการ/)).toBeVisible();
});

test("ประวัติในหน้าแคมเปญเห็นการสร้าง/ส่ง/อนุมัติ และสื่อที่เพิ่ม", async ({ page }) => {
  await page.goto(campaignUrl);
  const history = page.locator("section").filter({ has: page.getByRole("heading", { name: "ประวัติ", exact: true }) });
  await expect(history.getByText("draft → review")).toBeVisible();
  await expect(history.getByText("review → approved")).toBeVisible();
  await expect(history.getByText(new RegExp(fileName.replace(/[.]/g, "\\.")))).toBeVisible();
  await expect(history.getByText("E2E ผู้อนุมัติ")).toBeVisible();
});
