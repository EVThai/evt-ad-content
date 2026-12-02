// Smoke test เว็บ dev ที่เปิดอยู่ (ค่าเริ่มต้น localhost:3010 + ฐานข้อมูล evt_ad_content ของเครื่องนี้)
// รัน: pnpm --filter @evt/ad-web e2e:dev  (ต้องเปิดเว็บ dev ไว้ก่อน — config นี้ไม่เปิดเซิร์ฟเวอร์เอง)
// อ่านอย่างเดียว: เปิดทุกหน้าด้วย GET แล้วตรวจว่าไม่มี error · ไม่ล้าง/ไม่สร้างข้อมูล (มีแค่ login ที่สร้าง session + บันทึกการใช้งาน)
// ต่างจาก playwright.config.ts (ชุดเต็มที่ล้างฐานข้อมูล *_e2e และสร้างข้อมูลทดสอบ)
import { defineConfig, devices } from "@playwright/test";

export const DEV_BASE_URL = process.env.DEV_BASE_URL ?? "http://localhost:3010";
// กันยิงผิดที่: ชุดนี้ login ด้วยบัญชี dev — ใช้ได้เฉพาะเครื่องนี้ ห้ามชี้ production
if (!["localhost", "127.0.0.1"].includes(new URL(DEV_BASE_URL).hostname)) throw new Error(`DEV_BASE_URL ต้องเป็นเครื่องนี้ (ได้ ${DEV_BASE_URL})`);

export default defineConfig({
  testDir: "./e2e-dev",
  outputDir: "./e2e-dev/.results",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000, // next dev compile หน้าแรกครั้งแรกช้า
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e-dev/.report" }]],
  use: {
    baseURL: DEV_BASE_URL,
    locale: "th-TH",
    timezoneId: "Asia/Bangkok",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "smoke", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"] },
  ],
});
