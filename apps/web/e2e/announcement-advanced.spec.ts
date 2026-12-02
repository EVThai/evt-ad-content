// ประกาศขั้นสูง: ตั้งเวลา (รอเริ่ม) · แก้ไข · คัดลอก · เลือกเฉพาะเส้นทาง · ประเภทฉุกเฉิน · ตั้งสีประเภท (ผู้ดูแลระบบเท่านั้น)
import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./env";
import { pick, uniq } from "./helpers";

const item = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const tomorrow = () => new Date(Date.now() + 7 * 3600e3 + 86400e3).toISOString().slice(0, 10);

test("ตั้งเวลาพรุ่งนี้ → รอเริ่ม · แก้ข้อความ · คัดลอกได้ฟอร์มเดิม", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const name = uniq("E2E ตั้งเวลา");
  await page.goto("/emergency");
  // radio ซ่อน (sr-only) — กดที่ป้ายแบบที่ผู้ใช้กด
  await page.locator("label").filter({ has: page.getByRole("radio", { name: "ฉุกเฉิน · เล็กน้อย" }) }).click();
  await expect(page.getByRole("radio", { name: "ฉุกเฉิน · เล็กน้อย" })).toBeChecked();
  await page.getByLabel("ชื่อประกาศ (ไม่บังคับ)").fill(name);
  await pick(page, "โครงการ", "(CU)");
  await page.getByLabel(/^ข้อความ/).fill("ปิดถนนหน้าคณะช่วงเช้า");
  await page.getByLabel("ตั้งช่วงวันเวลา").check();
  await page.getByLabel("เริ่ม", { exact: true }).fill(`${tomorrow()}T08:00`);
  await page.getByLabel("สิ้นสุด", { exact: true }).fill(`${tomorrow()}T09:00`);
  await page.getByRole("button", { name: "บันทึกประกาศตั้งเวลา" }).click();
  await expect(item(page, name)).toContainText("รอเริ่ม");
  await expect(item(page, name)).toContainText("ฉุกเฉิน · เล็กน้อย");

  await item(page, name).getByRole("button", { name: "แก้ไข" }).click();
  await page.getByLabel(/^ข้อความ/).fill("ปิดถนนหน้าคณะ เลี่ยงไปทางประตู 2");
  await page.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
  await expect(item(page, name)).toContainText("เลี่ยงไปทางประตู 2");

  await item(page, name).getByRole("button", { name: "คัดลอก" }).click();
  await expect(page.getByLabel(/^ข้อความ/)).toHaveValue("ปิดถนนหน้าคณะ เลี่ยงไปทางประตู 2");
});

test("ส่งเฉพาะเส้นทาง → รายการบอกเส้นทางที่เลือก", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  const name = uniq("E2E เฉพาะสาย");
  await page.goto("/emergency");
  await page.getByLabel("ชื่อประกาศ (ไม่บังคับ)").fill(name);
  await pick(page, "โครงการ", "(CU)");
  await page.getByLabel("เฉพาะเส้นทาง").check();
  await page.getByLabel("สาย 1").check();
  await page.getByLabel(/^ข้อความ/).fill("รถสาย 1 ล่าช้า 10 นาที");
  await page.getByRole("button", { name: /^ส่ง/ }).click();
  await expect(item(page, name)).toContainText("สาย 1");
  await expect(item(page, name)).toContainText("กำลังแสดง");
});

test("ตั้งสีประเภทประกาศ → บันทึก · คืนค่าเริ่มต้น", async ({ page }) => {
  await page.goto("/emergency");
  const hex = page.getByLabel("ประกาศทั่วไป รหัสสีพื้นหลัง");
  const before = await hex.inputValue();
  await hex.fill("#123456");
  const saved = () => page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith("/api/admin/emergency/styles"));
  await Promise.all([saved(), page.getByRole("button", { name: "บันทึกสี" }).click()]);
  await page.reload();
  await expect(page.getByLabel("ประกาศทั่วไป รหัสสีพื้นหลัง")).toHaveValue("#123456");

  await page.getByRole("listitem").filter({ has: page.getByLabel("ประกาศทั่วไป รหัสสีพื้นหลัง") }).getByRole("button", { name: "คืนค่าเริ่มต้น" }).click();
  await Promise.all([saved(), page.getByRole("button", { name: "บันทึกสี" }).click()]);
  await page.reload();
  await expect(page.getByLabel("ประกาศทั่วไป รหัสสีพื้นหลัง")).toHaveValue(before);
});

test("รหัสสีผิดรูปแบบ → บันทึกไม่ได้ · ยกเลิกที่แก้", async ({ page }) => {
  await page.goto("/emergency");
  const hex = page.getByLabel("ฉุกเฉิน · มาก รหัสสีตัวหนังสือ");
  const before = await hex.inputValue();
  await hex.fill("#12");
  await expect(page.getByRole("button", { name: "บันทึกสี" })).toBeDisabled();
  await page.getByRole("button", { name: "ยกเลิกที่แก้" }).click();
  await expect(hex).toHaveValue(before);
});

test.describe("ผู้ดูแลโครงการ", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เห็นสีแต่แก้ไม่ได้ · ส่งประกาศได้เฉพาะโครงการตัวเอง", async ({ page }) => {
    await page.goto("/emergency");
    await expect(page.getByRole("heading", { name: "สีของประกาศแต่ละประเภท" })).toBeVisible();
    await expect(page.getByLabel("ประกาศทั่วไป รหัสสีพื้นหลัง")).toHaveCount(0);
    const project = page.getByRole("combobox", { name: /^โครงการ/ });
    await project.click();
    await expect(page.getByRole("option")).toHaveText([/\(CU\)/]);
  });
});
