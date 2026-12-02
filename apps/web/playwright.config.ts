// Playwright E2E (AD-158) — ทดสอบส่วนที่ทำงานในเบราว์เซอร์ (อัปโหลด/sha256, ฟอร์ม, workflow, เมนูตามบทบาท)
// รัน: pnpm --filter @evt/ad-web e2e (ตั้ง E2E_DATABASE_URL ไว้ก่อน) · ทุกรอบเริ่มด้วย db.setup.ts ล้างฐานข้อมูล E2E แล้ว login ทุกบทบาท
// เซิร์ฟเวอร์: next dev ที่พอร์ต 3011 + โฟลเดอร์ build .next-e2e — เปิดพร้อม `pnpm dev` (3010) ได้
// ใช้ next dev แม้ใน CI เพราะ production mode ปิดที่เก็บไฟล์ local (.dev-storage) และ E2E ไม่ต่อ R2
import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_PORT, authFile, e2eDatabaseUrl } from "./e2e/env";

const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.results",
  // ฐานข้อมูลเดียวกันทั้งชุด — รันทีละไฟล์ให้ผลแน่นอน
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  // ทั้งชุดเกินนี้ = ล้มพร้อมรายงาน (ไม่ปล่อยให้ CI ตัดทิ้งแบบไม่มีผล)
  globalTimeout: CI ? 15 * 60_000 : undefined,
  expect: { timeout: 15_000 },
  // CI: list = เห็นทีละข้อใน log ระหว่างรัน · github = annotation ใน PR
  reporter: CI
    ? [["list"], ["github"], ["html", { open: "never", outputFolder: "e2e/.report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "e2e/.report" }]],
  use: {
    baseURL: E2E_BASE_URL,
    locale: "th-TH",
    timezoneId: "Asia/Bangkok",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "db", testMatch: /db\.setup\.ts/ },
    { name: "setup", testMatch: /auth\.setup\.ts/, dependencies: ["db"] },
    { name: "chromium", use: { ...devices["Desktop Chrome"], storageState: authFile("admin") }, dependencies: ["setup"] },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${E2E_PORT}`,
    // หน้า login ไม่ต้องใช้ฐานข้อมูล — /api/health ตอบ 503 จนกว่า db.setup จะสร้างฐานข้อมูล E2E (เช่น CI รอบแรก)
    // ถ้ารอ health จะค้างตลอด เพราะ db.setup เริ่มได้หลังเซิร์ฟเวอร์พร้อมเท่านั้น
    url: `${E2E_BASE_URL}/login`,
    reuseExistingServer: !CI,
    timeout: 180_000,
    // ปิดแบบ Ctrl+C ให้ next dev ปิด process ลูกเอง — บน Linux ถ้าตัดทันที process ลูกค้างถือ stdout ไว้
    // แล้ว Playwright รอปิดเซิร์ฟเวอร์จนหมดเวลา (CI 2026-12-02: 67 passed แต่ค้างตอนปิด 15 นาที) · Windows ไม่ใช้ค่านี้
    gracefulShutdown: { signal: "SIGINT", timeout: 10_000 },
    stdout: CI ? "pipe" : "ignore", // CI: เห็น error ฝั่งเซิร์ฟเวอร์ใน log
    stderr: "pipe",
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? ".next-e2e",
      CRON_SECRET: "e2e-cron-secret-0123456789",
      // บังคับโหมดที่ E2E ต้องการ แม้ shell ของผู้รันตั้งค่าเหล่านี้ไว้: บัญชีระบบเอง · เก็บไฟล์ local · ไม่ต่อระบบภายนอก
      EVT_OFFICE_API_URL: "",
      R2_ACCOUNT_ID: "",
      STATION_API_BASE_URL: "",
      STATION_API_KEY: "",
      FCM_SERVICE_ACCOUNT_JSON: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
