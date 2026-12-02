// ขั้นแรกของทุกรอบ: ล้างและเตรียมฐานข้อมูล E2E — ทำงานเหมือนกันไม่ว่ารันจาก pnpm e2e, UI mode หรือ extension ของ VS Code
// (เป็น project dependency แทน globalSetup เพื่อให้ extension/UI mode เรียกด้วยเมื่อรัน test เดียว)
import { test as setup } from "@playwright/test";
import { resetE2eDb } from "./reset-db";

setup("reset ฐานข้อมูล E2E", async () => {
  setup.setTimeout(120_000);
  await resetE2eDb();
});
