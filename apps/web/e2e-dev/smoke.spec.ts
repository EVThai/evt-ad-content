// Smoke test เว็บ dev: เปิดทุกหน้า (รวมหน้ารายละเอียดรายการแรกที่มี) แล้วตรวจว่า
// - ตอบไม่ใช่ 4xx/5xx · มีหัวข้อหน้า (render ได้จริง ไม่ใช่หน้า error)
// - ไม่มี JS error ในเบราว์เซอร์ / console.error / request ในเว็บนี้ที่ได้ 5xx
// อ่านอย่างเดียว — ไม่กดปุ่มที่บันทึก/ลบข้อมูล
import { expect, test as base, type Page } from "@playwright/test";
import { devAuthFile } from "./env";

/** เก็บปัญหาที่เกิดระหว่าง test แล้วตรวจท้าย test อัตโนมัติ */
const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(`JS error: ${e.message}`));
      page.on("console", (m) => {
        // "Failed to load resource" ซ้ำกับที่ตรวจจาก response ด้านล่าง (และหน้า 404 ที่ตั้งใจเปิดก็ทำให้เกิด)
        if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push(`console.error: ${m.text().slice(0, 300)}`);
      });
      page.on("response", (r) => {
        if (!r.url().startsWith(baseURL!)) return;
        const path = r.url().replace(baseURL!, "");
        // 5xx ทุกชนิด · 404 ของไฟล์ประกอบหน้า (รูป/script/css/API) — 404 ของตัวหน้าเองตรวจใน test ที่ตั้งใจเปิด
        if (r.status() >= 500) problems.push(`HTTP ${r.status()}: ${path}`);
        else if (r.status() === 404 && r.request().resourceType() !== "document") problems.push(`HTTP 404 (${r.request().resourceType()}): ${path}`);
      });
      await use(problems);
      expect(problems, "ปัญหาที่พบระหว่างเปิดหน้า").toEqual([]);
    },
    { auto: true },
  ],
});

async function open(page: Page, path: string) {
  const res = await page.goto(path);
  expect(res?.status(), `${path} ตอบ`).toBeLessThan(400);
  await expect(page.locator("h1").first(), `${path} ไม่มีหัวข้อหน้า`).toBeVisible();
  // หน้า error ของ Next dev (overlay / _error)
  await expect(page.locator("nextjs-portal [data-nextjs-dialog]"), `${path} มี error overlay`).toHaveCount(0);
}

/** ลิงก์แรกในหน้า list ที่ตรง pattern — ไม่มีข้อมูล = ข้าม test */
async function firstLink(page: Page, listPath: string, href: RegExp) {
  await open(page, listPath);
  const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  return hrefs.find((h) => href.test(h)) ?? null;
}

test.describe("ผู้ดูแลระบบ (admin)", () => {
  test.use({ storageState: devAuthFile("admin") });

  const PAGES = ["/", "/campaigns", "/campaigns/new", "/approvals", "/advertisers", "/projects", "/devices", "/emergency", "/reports", "/audit", "/account/password"];
  for (const path of PAGES) test(`เปิด ${path}`, async ({ page }) => open(page, path));

  test("หน้ารายละเอียดแคมเปญแรก", async ({ page }) => {
    const href = await firstLink(page, "/campaigns", /^\/campaigns\/[0-9a-f-]{36}$/);
    test.skip(!href, "ยังไม่มีแคมเปญในฐานข้อมูล dev");
    await open(page, href!);
    await expect(page.getByRole("heading", { name: "พื้นที่แสดง" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "สื่อที่เล่น" })).toBeVisible();
  });

  test("หน้าคลังสื่อของผู้ลงโฆษณาแรก", async ({ page }) => {
    const href = await firstLink(page, "/advertisers", /^\/advertisers\/[0-9a-f-]{36}$/);
    test.skip(!href, "ยังไม่มีผู้ลงโฆษณา");
    await open(page, href!);
  });

  test("หน้าตัวอย่างจอในรถของโครงการแรก", async ({ page }) => {
    const href = await firstLink(page, "/projects", /^\/projects\/[^/]+\/preview$/);
    test.skip(!href, "ยังไม่มีโครงการ (กดดึงข้อมูลโครงการก่อน)");
    await open(page, href!);
    await expect(page.getByText(/ทั้งหมดที่ส่งให้แอป \d+ รายการ/)).toBeVisible();
  });

  test("หน้าดูตัวอย่าง manifest ของอุปกรณ์แบบเก่า", async ({ page }) => {
    const href = await firstLink(page, "/devices", /^\/devices\/[0-9a-f-]{36}\/manifest$/);
    test.skip(!href, "ไม่มีอุปกรณ์แบบเก่า");
    await open(page, href!);
  });

  test("บันทึกการใช้งาน: ตัวกรองทำงาน", async ({ page }) => {
    await open(page, "/audit?hideAuth=1");
    await expect(page.getByRole("button", { name: "ค้นหา" })).toBeVisible();
    await open(page, "/audit?action=login");
    // login ของ setup เมื่อกี้ต้องอยู่ในรายการ
    await expect(page.getByRole("row").filter({ hasText: "เข้าสู่ระบบ" }).first()).toBeVisible();
  });

  test("API: health / me", async ({ page }) => {
    expect((await page.request.get("/api/health")).status()).toBe(200);
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(200);
    expect(((await me.json()) as { role: string }).role).toBe("super_admin");
  });
});

test.describe("ฝ่ายขาย (user)", () => {
  test.use({ storageState: devAuthFile("sales") });

  for (const path of ["/", "/campaigns", "/campaigns/new", "/advertisers", "/reports"]) test(`เปิด ${path}`, async ({ page }) => open(page, path));

  test("เมนูที่ไม่มีสิทธิ์ → 404", async ({ page }) => {
    for (const path of ["/audit", "/devices", "/projects", "/emergency", "/approvals"]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(404);
    }
  });
});
