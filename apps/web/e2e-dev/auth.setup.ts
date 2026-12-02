// login บัญชี dev (seed:dev — admin = ผู้ดูแลระบบ, user = ฝ่ายขาย) แล้วเก็บ cookie · เช็กก่อนว่าเว็บ dev เปิดอยู่
import { expect, test as setup } from "@playwright/test";
import { DEV_USERS, devAuthFile, type DevRole } from "./env";

setup("เว็บ dev เปิดอยู่และต่อฐานข้อมูลได้", async ({ request, baseURL }) => {
  const res = await request.get("/api/health").catch(() => null);
  expect(res, `เปิดเว็บ dev ที่ ${baseURL} ก่อน (pnpm --filter @evt/ad-web dev พร้อม DATABASE_URL)`).not.toBeNull();
  expect(res!.status(), "/api/health ไม่ตอบ 200 — เว็บล่มหรือต่อฐานข้อมูลไม่ได้").toBe(200);
  expect(await res!.json()).toEqual({ status: "ok", db: "ok" });
});

for (const role of Object.keys(DEV_USERS) as DevRole[]) {
  setup(`login: ${role}`, async ({ page }) => {
    const u = DEV_USERS[role];
    await page.goto("/login");
    await page.getByLabel("ชื่อผู้ใช้หรืออีเมล").fill(u.username);
    await page.getByLabel("รหัสผ่าน").fill(u.password);
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
    await expect(page, `login ${u.username} ไม่สำเร็จ — รัน pnpm --filter @evt/ad-db seed:dev หรือตั้ง DEV_SMOKE_*`).toHaveURL("/");
    await page.context().storageState({ path: devAuthFile(role) });
  });
}
