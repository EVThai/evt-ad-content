// login / redirect / กัน open redirect / รหัสชั่วคราว / logout — ไม่ใช้ cookie ที่เตรียมไว้
import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, E2E_TEMP_USER, E2E_USERS } from "./env";
import { formAlert, login } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

test("เข้าหน้าที่ต้อง login → ไปหน้า login แล้วกลับมาหน้าเดิมหลัง login", async ({ page }) => {
  await page.goto("/campaigns");
  await expect(page).toHaveURL(/\/login\?next=%2Fcampaigns$/);
  await page.getByLabel("ชื่อผู้ใช้หรืออีเมล").fill(E2E_USERS.sales.username);
  await page.getByLabel("รหัสผ่าน").fill("E2e-Passw0rd!");
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL("/campaigns");
  await expect(page.getByRole("heading", { name: "แคมเปญ", exact: true })).toBeVisible();
});

test("รหัสผิด → แจ้งเตือน ไม่เข้าระบบ", async ({ page }) => {
  await login(page, E2E_USERS.approver.username, "wrong-password");
  await expect(formAlert(page)).toHaveText("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  await expect(page).toHaveURL(/\/login/);
});

test("?next ชี้ออกนอกเว็บ (//, /\\, tab) → อยู่ในเว็บนี้เสมอ", async ({ page }) => {
  for (const next of ["//evil.example/x", "/\\evil.example", "/\t/evil.example"]) {
    await page.context().clearCookies();
    await login(page, E2E_USERS.sales.username, undefined, next);
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    expect(new URL(page.url()).origin).toBe(E2E_BASE_URL);
  }
});

test("รหัสชั่วคราว → ถูกพาไปเปลี่ยนรหัส และเข้าหน้าอื่นไม่ได้จนกว่าจะเปลี่ยน", async ({ page }) => {
  await login(page, E2E_TEMP_USER.username);
  await expect(page).toHaveURL("/account/password");
  await page.goto("/campaigns");
  await expect(page).toHaveURL("/account/password");
});

test("ออกจากระบบ → กลับหน้า login และเข้าหน้าหลังบ้านไม่ได้", async ({ page }) => {
  await login(page, E2E_USERS.sales.username);
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "ออกจากระบบ" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/reports");
  await expect(page).toHaveURL(/\/login\?next=%2Freports$/);
});
