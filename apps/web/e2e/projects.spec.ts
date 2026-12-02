// หน้าโครงการ: ค้นหา · ตั้งค่า (ต้องอนุมัติ / สัดส่วน / หมวดที่ห้าม) · ผู้ดูแลโครงการ · ปุ่มดึงข้อมูล · สิทธิ์ของผู้ดูแลโครงการ
import { expect, test } from "@playwright/test";
import { authFile } from "./env";
import { formAlert } from "./helpers";

const card = (page: import("@playwright/test").Page, code: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`\\(${code}\\)`) }) });

test("ค้นหาโครงการจากชื่อหรือรหัส", async ({ page }) => {
  await page.goto("/projects");
  const search = page.getByLabel("ค้นหาโครงการ");
  await search.fill("เกษตร");
  await expect(page.getByText("พบ 1 จาก 2 โครงการ")).toBeVisible();
  await expect(card(page, "KU")).toBeVisible();
  await expect(card(page, "CU")).toHaveCount(0);
  await search.fill("cu");
  await expect(card(page, "CU")).toBeVisible();
  await search.fill("ไม่มีโครงการนี้");
  await expect(page.getByText(/ไม่พบโครงการที่ตรงกับ/)).toBeVisible();
});

test("แก้การตั้งค่าโครงการ → บันทึกแล้วอยู่หลังโหลดหน้าใหม่ · ยกเลิกไม่บันทึก", async ({ page }) => {
  await page.goto("/projects");
  const ku = card(page, "KU");
  await ku.getByRole("button", { name: "แก้ไขการตั้งค่า" }).click();
  await ku.getByLabel("โฆษณาเชิงพาณิชย์ต้องให้โครงการกดอนุมัติก่อนขึ้น").check();
  await ku.getByRole("spinbutton").fill("35");
  await ku.getByLabel("การพนัน/เสี่ยงโชค").check();
  await ku.getByLabel("การเมือง").check();
  await ku.getByRole("button", { name: "บันทึก", exact: true }).click();
  await expect(ku.getByText("35%")).toBeVisible();
  await page.reload();
  const after = card(page, "KU");
  await expect(after.locator("dd").nth(0)).toHaveText("เปิด");
  await expect(after.locator("dd").nth(1)).toHaveText("35%");
  await expect(after.locator("dd").nth(2)).toHaveText(/การพนัน\/เสี่ยงโชค.*การเมือง|การเมือง.*การพนัน\/เสี่ยงโชค/);

  await after.getByRole("button", { name: "แก้ไขการตั้งค่า" }).click();
  await after.getByRole("spinbutton").fill("90");
  await after.getByRole("button", { name: "ยกเลิก" }).click();
  await expect(after.locator("dd").nth(1)).toHaveText("35%");
});

test("เพิ่ม / ลบผู้ดูแลโครงการ · username ผิดรูปแบบ → แจ้งเตือน", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/projects");
  const ku = card(page, "KU");
  const input = ku.getByLabel("username ของ EVT Staff Portal");
  await input.fill("ชื่อไทย");
  await ku.getByRole("button", { name: "เพิ่ม", exact: true }).click();
  await expect(formAlert(ku)).toContainText("username");
  await input.fill("e2e-new-admin");
  await ku.getByRole("button", { name: "เพิ่ม", exact: true }).click();
  await expect(ku.getByText("e2e-new-admin", { exact: true })).toBeVisible();
  await ku.getByRole("button", { name: "ลบ e2e-new-admin" }).click();
  await expect(ku.getByText("e2e-new-admin", { exact: true })).toHaveCount(0);
});

test("ปุ่มดึงข้อมูลโครงการ: E2E ไม่ได้ตั้ง Station API → แจ้งเหตุผล", async ({ page }) => {
  await page.goto("/projects");
  await expect(page.getByText(/ดึงล่าสุด:/)).toBeVisible();
  await page.getByRole("button", { name: "ดึงข้อมูลโครงการ" }).click();
  await expect(formAlert(page)).toContainText("ยังไม่ได้ตั้งค่า Station API");
});

test("ลิงก์ดูตัวอย่างจอในรถ", async ({ page }) => {
  await page.goto("/projects");
  await card(page, "CU").getByRole("link", { name: "ดูตัวอย่างจอในรถ" }).click();
  await expect(page).toHaveURL("/projects/CU/preview");
});

test.describe("ผู้ดูแลโครงการ CU", () => {
  test.use({ storageState: authFile("projectAdmin") });

  test("เห็นเฉพาะโครงการตัวเอง · ไม่มีปุ่มดึงข้อมูล / เพิ่มผู้ดูแล · แก้การตั้งค่าโครงการตัวเองได้", async ({ page }) => {
    await page.goto("/projects");
    await expect(card(page, "CU")).toBeVisible();
    await expect(card(page, "KU")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "ดึงข้อมูลโครงการ" })).toHaveCount(0);
    await expect(page.getByLabel("username ของ EVT Staff Portal")).toHaveCount(0);
    await expect(card(page, "CU").getByRole("button", { name: "แก้ไขการตั้งค่า" })).toBeVisible();
  });
});
