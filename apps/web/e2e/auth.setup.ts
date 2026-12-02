// login ครั้งเดียวต่อบทบาท แล้วเก็บ cookie ไว้ให้ test อื่นใช้ (storageState)
import { test as setup, expect } from "@playwright/test";
import { E2E_USERS, authFile, type E2eRole } from "./env";
import { login } from "./helpers";

for (const role of Object.keys(E2E_USERS) as E2eRole[]) {
  setup(`login: ${role}`, async ({ page }) => {
    await login(page, E2E_USERS[role].username);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: `สวัสดี ${E2E_USERS[role].displayName}` })).toBeVisible();
    await page.context().storageState({ path: authFile(role) });
  });
}
