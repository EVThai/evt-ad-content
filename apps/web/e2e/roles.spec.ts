// เมนูตามบทบาท (nav.ts) — เมนูที่ไม่มีสิทธิ์ต้องไม่แสดง และพิมพ์ URL เข้าเองได้ 404
import { expect, test } from "@playwright/test";
import { authFile, type E2eRole } from "./env";

const MENUS = ["แคมเปญ", "อนุมัติโฆษณา", "ผู้ลงโฆษณา / สื่อ", "โครงการ", "อุปกรณ์", "ประกาศ", "เพลง", "รายงาน", "บันทึกการใช้งาน"] as const;
const SEES: Record<E2eRole, readonly (typeof MENUS)[number][]> = {
  admin: MENUS,
  sales: ["แคมเปญ", "ผู้ลงโฆษณา / สื่อ", "รายงาน"],
  projectAdmin: ["แคมเปญ", "อนุมัติโฆษณา", "ผู้ลงโฆษณา / สื่อ", "โครงการ", "อุปกรณ์", "ประกาศ", "รายงาน", "บันทึกการใช้งาน"],
  approver: ["แคมเปญ", "รายงาน"],
};
const HREF: Record<(typeof MENUS)[number], string> = {
  แคมเปญ: "/campaigns",
  อนุมัติโฆษณา: "/approvals",
  "ผู้ลงโฆษณา / สื่อ": "/advertisers",
  โครงการ: "/projects",
  อุปกรณ์: "/devices",
  ประกาศ: "/emergency",
  เพลง: "/music",
  รายงาน: "/reports",
  บันทึกการใช้งาน: "/audit",
};

for (const role of Object.keys(SEES) as E2eRole[]) {
  test.describe(role, () => {
    test.use({ storageState: authFile(role) });

    test("เมนูที่เห็น / ไม่เห็น", async ({ page }) => {
      // หน้ารายงานไม่มีการ์ดเมนูแบบหน้าแรก — ลิงก์ที่เจอคือ sidebar เท่านั้น
      await page.goto("/reports");
      const nav = page.locator("aside");
      for (const m of MENUS) {
        const link = nav.getByRole("link", { name: m, exact: true });
        if (SEES[role].includes(m)) await expect(link, m).toBeVisible();
        else await expect(link, m).toHaveCount(0);
      }
    });

    test("พิมพ์ URL เมนูที่ไม่มีสิทธิ์ → 404", async ({ page }) => {
      for (const m of MENUS.filter((x) => !SEES[role].includes(x))) {
        const res = await page.goto(HREF[m]);
        expect(res?.status(), m).toBe(404);
      }
      // เมนูย่อยใช้สิทธิ์ของเมนูหลัก (AD-172)
      if (!SEES[role].includes("อุปกรณ์")) expect((await page.goto("/devices/battery"))?.status(), "วิเคราะห์แบตเตอรี่").toBe(404);
    });
  });
}
