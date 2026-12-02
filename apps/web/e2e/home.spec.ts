// หน้าแรก: การ์ดเตือน (login ไม่สำเร็จ / แคมเปญรออนุมัติ) · การ์ดเมนูตามบทบาท · sidebar ย่อได้
// + ส่วนประกอบที่ใช้ทั้งเว็บ: dropdown ค้นหาได้ (คีย์บอร์ด)
import { expect, test } from "@playwright/test";
import { createCampaign } from "./api";
import { E2E_USERS, authFile } from "./env";
import { combobox, uniq } from "./helpers";

test("ผู้ดูแลระบบ: การ์ด login ไม่สำเร็จ → ไปหน้าบันทึกที่กรองไว้ · การ์ดแคมเปญรออนุมัติ", async ({ page, playwright }) => {
  const anon = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  await anon.post("/api/auth/login", { data: { username: E2E_USERS.approver.username, password: "wrong-password-x" } });
  await anon.dispose();
  await createCampaign(page.request, { name: uniq("E2E รอ"), kind: "system", targets: ["CU"], creatives: [{ text: "x" }], until: "submit" });

  await page.goto("/");
  await expect(page.getByRole("link", { name: /แคมเปญรออนุมัติ/ })).toBeVisible();
  const failed = page.getByRole("link", { name: /ครั้งที่เข้าสู่ระบบไม่สำเร็จใน 24 ชม\./ });
  await expect(failed).toBeVisible();
  await failed.click();
  await expect(page).toHaveURL("/audit?action=login_failed");
  await expect(page.getByRole("row").filter({ hasText: "เข้าสู่ระบบไม่สำเร็จ" }).first()).toBeVisible();
});

test.describe("ฝ่ายขาย", () => {
  test.use({ storageState: authFile("sales") });
  test("การ์ดเมนูเฉพาะที่มีสิทธิ์ · ไม่มีการ์ดเตือนของผู้ดูแล", async ({ page }) => {
    await page.goto("/");
    const main = page.locator("main");
    await expect(main.getByRole("link", { name: /^แคมเปญ/ })).toBeVisible();
    await expect(main.getByRole("link", { name: /^รายงาน/ })).toBeVisible();
    await expect(main.getByRole("link", { name: /^บันทึกการใช้งาน/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: /ครั้งที่เข้าสู่ระบบไม่สำเร็จ/ })).toHaveCount(0);
  });
});

test("sidebar ย่อ / ขยายได้ และจำค่าไว้หลังโหลดหน้าใหม่", async ({ page }) => {
  await page.goto("/reports");
  const label = page.locator("aside").getByText("บันทึกการใช้งาน", { exact: true });
  await expect(label).toBeVisible();
  await page.getByRole("button", { name: /ย่อ|ซ่อนเมนู|collapse/i }).first().click();
  await expect(label).toBeHidden();
  await page.reload();
  await expect(page.locator("aside").getByText("บันทึกการใช้งาน", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: /ขยาย|แสดงเมนู|expand/i }).first().click();
  await expect(page.locator("aside").getByText("บันทึกการใช้งาน", { exact: true })).toBeVisible();
});

test("dropdown ค้นหาได้: พิมพ์กรอง · ลูกศร + Enter เลือก · Esc ปิดโดยไม่เปลี่ยนค่า", async ({ page }) => {
  await page.goto("/reports");
  const box = combobox(page, "แยกตาม");
  await expect(box).toHaveValue("แคมเปญ");
  await box.click();
  await expect(box).toHaveAttribute("aria-expanded", "true");
  await box.fill("อุป");
  await expect(page.getByRole("option")).toHaveText(["อุปกรณ์"]);
  await box.press("Enter");
  await expect(box).toHaveValue("อุปกรณ์");

  await box.click();
  await box.press("ArrowDown");
  await box.press("Escape");
  await expect(box).toHaveAttribute("aria-expanded", "false");
  await expect(box).toHaveValue("อุปกรณ์");

  await box.click();
  await box.fill("วัน");
  await box.press("ArrowDown");
  await box.press("ArrowUp");
  await box.press("Enter");
  await expect(box).toHaveValue("วัน");
});
