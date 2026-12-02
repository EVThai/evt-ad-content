// ประกาศ: ส่งทันที → กำลังแสดง → ปิด → เปิดกลับ → ลบ (กล่องยืนยันของเบราว์เซอร์กดตกลงอัตโนมัติ)
import { expect, test } from "@playwright/test";
import { pick, uniq } from "./helpers";

test("ส่งประกาศทั่วไป แล้วปิด / เปิด / ลบ จากรายการ", async ({ page }) => {
  const name = uniq("E2E ประกาศ");
  page.on("dialog", (d) => void d.accept());
  await page.goto("/emergency");
  await page.getByLabel("ชื่อประกาศ (ไม่บังคับ)").fill(name);
  await pick(page, "โครงการ", "(CU)");
  await page.getByLabel(/^ข้อความ/).fill("ทดสอบระบบประกาศจาก Playwright");
  await page.getByRole("button", { name: /^ส่ง/ }).click();

  const item = page.getByRole("listitem").filter({ hasText: name });
  await expect(item).toContainText("กำลังแสดง");
  await item.getByRole("button", { name: "ปิด", exact: true }).click();
  await expect(item).toContainText("ปิดอยู่");
  await item.getByRole("button", { name: "เปิด", exact: true }).click();
  await expect(item).toContainText("กำลังแสดง");
  await item.getByRole("button", { name: "ลบ", exact: true }).click();
  await expect(item).toHaveCount(0);
});
