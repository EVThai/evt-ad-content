// เปลี่ยนรหัสผ่าน (บัญชีรหัสชั่วคราว): ยืนยันไม่ตรง · ไม่ผ่านนโยบาย · รหัสเดิมผิด · สำเร็จ → เข้าหน้าแรก · login ด้วยรหัสใหม่
import { expect, test } from "@playwright/test";
import { E2E_PASSWORD, E2E_TEMP_USER2 } from "./env";
import { formAlert, login } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

test("บังคับเปลี่ยนรหัสชั่วคราวจนสำเร็จ แล้ว login ด้วยรหัสใหม่", async ({ page }) => {
  const NEW = "Bangkok-Bus-2026";
  await login(page, E2E_TEMP_USER2.username);
  await expect(page).toHaveURL("/account/password");
  const fill = async (current: string, next: string, confirm: string) => {
    await page.getByLabel("รหัสผ่านปัจจุบัน").fill(current);
    await page.getByLabel("รหัสผ่านใหม่", { exact: true }).fill(next);
    await page.getByLabel("ยืนยันรหัสผ่านใหม่").fill(confirm);
    await page.getByRole("button", { name: "บันทึกรหัสผ่านใหม่" }).click();
  };

  await fill(E2E_PASSWORD, NEW, `${NEW}x`);
  await expect(formAlert(page)).toBeVisible();
  await fill(E2E_PASSWORD, "short1", "short1");
  await expect(formAlert(page)).toContainText("อย่างน้อย 12");
  await fill("wrong-current-1", NEW, NEW);
  await expect(formAlert(page)).toBeVisible();

  await fill(E2E_PASSWORD, NEW, NEW);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: `สวัสดี ${E2E_TEMP_USER2.displayName}` })).toBeVisible();

  await page.context().clearCookies();
  await login(page, E2E_TEMP_USER2.username, NEW);
  await expect(page).toHaveURL("/");
});
