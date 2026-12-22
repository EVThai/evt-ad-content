// เพลงพื้นหลัง (AD-177): อัปโหลด (ความยาว/sha256 อ่านใน browser) · ฟังตัวอย่าง · เลือกโครงการ · เรียงลำดับ · แก้ชื่อ/สิทธิ์ · ลบ
// ตรวจผลที่แอปได้ผ่าน GET /api/station/projects/:code/music · ผู้ดูแลระบบเท่านั้น (เมนูตามบทบาทอยู่ใน roles.spec.ts)
// ตั้งค่าการเล่นต่อโครงการ (AD-178): เปิด/ปิด · เลือกจอในรถ · ระดับเสียง · ช่วงเวลา · เล่น N เพลงแล้วพัก → playback ที่แอปได้
import { randomUUID } from "crypto";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./api";
import { authFile } from "./env";
import { uniq } from "./helpers";

test.describe.configure({ mode: "serial" });

/** MP3 เงียบ (MPEG-1 Layer III 128 kbps 44.1 kHz mono) — frames เปล่าถอดรหัสเป็นความเงียบ · 200 frames ≈ 5.2 วินาที */
function silentMp3(frames = 200) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

const first = uniq("เพลง E2E ก");
const second = uniq("เพลง E2E ข");
let appKey = "";

const tracks = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "เพลงทั้งหมด" }) });
const row = (page: Page, title: string) => tracks(page).getByTestId("music-track").filter({ has: page.getByTestId("music-title").getByText(title, { exact: true }) });
const playlist = (page: Page, code: string) => page.getByTestId(`playlist-${code}`);
const saved = (page: Page, method: string) => page.waitForResponse((r) => r.request().method() === method && r.url().includes("/api/admin/music/") && r.ok());

type Playback = { enabled: boolean; default_volume_pct: number; volume_set_at: string | null; hours: { start: string; end: string }[]; tracks_per_set: number | null; rest_minutes: number | null };

async function appMusic(page: Page, code = "CU", deviceId?: string) {
  const res = await page.request.get(`/api/station/projects/${code}/music`, { headers: { "x-api-key": appKey, ...(deviceId ? { "x-device-id": deviceId } : {}) } });
  expect(res.status()).toBe(200);
  return (await res.json()) as {
    project_code: string;
    playback: Playback;
    tracks: { track_id: string; title: string; mime: string; bytes: number; sha256: string; duration_ms: number; media_url: string }[];
  };
}

async function upload(page: Page, title: string, file: string) {
  const form = page.locator("section").filter({ has: page.getByRole("heading", { name: "อัปโหลดเพลง" }) });
  await form.locator('input[type="file"]').setInputFiles({ name: file, mimeType: "audio/mpeg", buffer: silentMp3() });
  await expect(form.getByLabel("ชื่อเพลง")).toHaveValue(file.replace(/\.mp3$/, ""));
  await form.getByLabel("ชื่อเพลง").fill(title);
  await form.getByLabel("ที่มาของสิทธิ์เปิดในที่สาธารณะ").fill("royalty-free จาก E2E license #1");
  await form.getByRole("button", { name: "อัปโหลดเพลง" }).click();
  await expect(row(page, title)).toBeVisible();
}

test("ออก key แอปไว้ตรวจผลที่แอปได้ · โครงการที่ยังไม่มีเพลงได้ tracks ว่าง", async ({ page }) => {
  const res = await page.request.post("/api/admin/app-keys", { data: { label: "E2E music" } });
  expect(res.status()).toBe(201);
  appKey = ((await res.json()) as { apiKey: string }).apiKey;
  expect(await appMusic(page)).toEqual({
    project_code: "CU",
    playback: { enabled: true, default_volume_pct: 50, volume_set_at: null, hours: [], tracks_per_set: null, rest_minutes: null },
    tracks: [],
  });
});

test("อัปโหลดเพลง → ความยาว/ขนาด/ตัวอย่าง · ต้องมีที่มาของสิทธิ์", async ({ page }) => {
  await page.goto("/music");
  await expect(page.getByRole("heading", { name: "เพลง", exact: true })).toBeVisible();
  await upload(page, first, "e2e-song-a.mp3");
  const r = row(page, first);
  await expect(r).toContainText("0:05");
  await expect(r).toContainText("0.1 MB");
  await expect(r.getByTestId("music-license")).toHaveText("สิทธิ์: royalty-free จาก E2E license #1");
  const audio = r.locator("audio");
  await expect(audio).toHaveAttribute("src", /^\/api\/admin\/music\/[0-9a-f-]{36}\/file$/);
  // ตัวอย่างโหลดได้ (redirect ไปที่เก็บไฟล์)
  const preview = await page.request.get((await audio.getAttribute("src"))!);
  expect(preview.status()).toBe(200);
  expect(preview.headers()["content-type"]).toBe("audio/mpeg");

  await upload(page, second, "e2e-song-b.mp3");

  // ไม่มีที่มาของสิทธิ์ — API ปฏิเสธแม้ข้ามฟอร์ม
  const bad = await page.request.post("/api/admin/music/upload-url", {
    data: { title: "x", licenseNote: " ", mime: "audio/mpeg", bytes: 100, originalName: "x.mp3", durationMs: 1000 },
  });
  expect(bad.status()).toBe(400);
  // ไฟล์เสียงยังอัปโหลดเป็นสื่อโฆษณาไม่ได้ (AD-122)
  const ad = await page.request.post("/api/admin/media/upload-url", { data: { kind: "audio", mime: "audio/mpeg", bytes: 100, originalName: "x.mp3", durationMs: 1000 } });
  expect(ad.status()).toBe(400);
});

test("เลือกโครงการ → แอปได้เพลงตามลำดับ · เลื่อนลำดับ · เอาออก", async ({ page }) => {
  await page.goto("/music");
  for (const t of [first, second]) {
    const box = row(page, t).getByRole("checkbox", { name: /\(CU\)$/ });
    await Promise.all([saved(page, "PUT"), box.check()]);
    await expect(box).toBeChecked();
  }
  const list = playlist(page, "CU").getByRole("listitem");
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`), new RegExp(`^2\\.${second}`)]);
  let app = await appMusic(page);
  expect(app.tracks.map((t) => t.title)).toEqual([first, second]);
  expect(app.tracks[0]).toMatchObject({ mime: "audio/mpeg", bytes: 417 * 200 });
  expect(app.tracks[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(app.tracks[0].duration_ms).toBeGreaterThan(4500);
  expect(app.tracks[0].duration_ms).toBeLessThan(6000);
  expect(app.tracks[0].media_url).toContain(`/api/station/projects/CU/music/${app.tracks[0].track_id}/file?v=${app.tracks[0].sha256.slice(0, 12)}`);
  const file = await page.request.get(app.tracks[0].media_url, { headers: { "x-api-key": appKey }, maxRedirects: 0 });
  expect(file.status()).toBe(302);
  // โครงการอื่นไม่ได้เพลงนี้
  expect((await appMusic(page, "KU")).tracks).toEqual([]);
  expect((await page.request.get(app.tracks[0].media_url.replace("/CU/", "/KU/"), { headers: { "x-api-key": appKey }, maxRedirects: 0 })).status()).toBe(404);

  await Promise.all([saved(page, "PUT"), playlist(page, "CU").getByRole("button", { name: `เลื่อน ${second} ขึ้น` }).click()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${second}`), new RegExp(`^2\\.${first}`)]);
  await expect(playlist(page, "CU").getByRole("button", { name: `เลื่อน ${second} ขึ้น` })).toBeDisabled();
  app = await appMusic(page);
  expect(app.tracks.map((t) => t.title)).toEqual([second, first]);

  // เอาออกจาก CU แล้วใส่กลับ = ต่อท้าย
  const box = row(page, second).getByRole("checkbox", { name: /\(CU\)$/ });
  await Promise.all([saved(page, "PUT"), box.uncheck()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`)]);
  await Promise.all([saved(page, "PUT"), box.check()]);
  await expect(list).toHaveText([new RegExp(`^1\\.${first}`), new RegExp(`^2\\.${second}`)]);
});

test("แก้ชื่อ/ที่มาของสิทธิ์ · ลบ → แอปไม่ได้เพลงนั้น · บันทึกการใช้งาน", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/music");
  const renamed = `${second} (แก้)`;
  await row(page, second).getByRole("button", { name: "แก้ไข" }).click();
  const form = tracks(page).getByTestId("music-track").filter({ has: page.getByRole("button", { name: "บันทึก" }) });
  await form.getByLabel("ชื่อเพลง").fill(renamed);
  await form.getByLabel("ที่มาของสิทธิ์เปิดในที่สาธารณะ").fill("ซื้อสิทธิ์จาก E2E Music #2");
  await Promise.all([saved(page, "PATCH"), form.getByRole("button", { name: "บันทึก" }).click()]);
  await expect(row(page, renamed).getByTestId("music-license")).toHaveText("สิทธิ์: ซื้อสิทธิ์จาก E2E Music #2");
  expect((await appMusic(page)).tracks.map((t) => t.title)).toEqual([first, renamed]);

  await Promise.all([saved(page, "DELETE"), row(page, renamed).getByRole("button", { name: "ลบ" }).click()]);
  await expect(row(page, renamed)).toHaveCount(0);
  expect((await appMusic(page)).tracks.map((t) => t.title)).toEqual([first]);

  await page.goto("/audit?entity=music_track");
  await expect(page.getByRole("row").filter({ hasText: renamed }).first()).toBeVisible();
});

test("ตั้งค่าการเล่น (AD-178): เลือกจอในรถ · ระดับเสียง · ช่วงเวลา · เล่น N เพลงแล้วพัก → playback ของแอป · ปิดเพลง", async ({ page }) => {
  // จอในรถของ CU สองเครื่อง (ปกติแอปลงทะเบียนเอง) + เครื่องของ KU ที่ต้องไม่ขึ้นในรายการของ CU
  const busA = randomUUID();
  const busB = randomUUID();
  const nameA = uniq("รถเพลง ก");
  const nameB = uniq("รถเพลง ข");
  const nameKu = uniq("รถเพลง KU");
  await sql("insert into app_installs (install_id, project_code, label) values ($1, 'CU', $2), ($3, 'CU', $4), ($5, 'KU', $6)", [busA, nameA, busB, nameB, randomUUID(), nameKu]);

  await page.goto("/music");
  const panel = page.getByTestId("music-settings-CU");
  await expect(panel.getByTestId("music-settings-summary")).toHaveText("เปิด · จอในรถทุกเครื่อง · 50 % · ทั้งวัน · เล่นต่อเนื่อง");
  // โครงการที่ยังไม่มีเพลงก็ตั้งค่าได้
  await expect(page.getByTestId("music-settings-KU").getByTestId("music-settings-summary")).toContainText("ยังไม่มีเพลง");
  await expect(page.getByText("การเปลี่ยนแปลงถึงเครื่องตอนเครื่อง sync เพลงครั้งถัดไป")).toBeVisible();
  await panel.locator("summary").click();

  await panel.getByRole("radio", { name: "เลือกเครื่อง" }).check();
  await expect(panel.getByRole("checkbox", { name: nameKu })).toHaveCount(0);
  await panel.getByRole("checkbox", { name: nameA }).check();
  await panel.getByLabel(/^ระดับเสียงเริ่มต้น/).fill("70");
  await expect(panel.getByTestId("music-volume-value")).toHaveText("70 %");
  await panel.getByRole("button", { name: "เพิ่มช่วงเวลา" }).click();
  await panel.getByLabel("เริ่ม ช่วงที่ 1").fill("10:00");
  await panel.getByLabel("สิ้นสุด ช่วงที่ 1").fill("10:00");
  await panel.getByRole("radio", { name: "เล่นเป็นรอบแล้วพัก" }).check();
  await panel.getByLabel("จำนวนเพลงต่อรอบ").fill("3");
  await panel.getByLabel("เวลาพัก (นาที)").fill("10");
  // ตรวจในหน้าเว็บก่อนส่ง
  await panel.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(panel.getByRole("alert")).toContainText("ต้องไม่เท่ากัน");
  await panel.getByLabel("สิ้นสุด ช่วงที่ 1").fill("14:00");
  await Promise.all([saved(page, "PUT"), panel.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  await expect(panel.getByRole("status")).toContainText("บันทึกแล้ว");
  await expect(panel.getByTestId("music-settings-summary")).toHaveText("เปิด · จอในรถ 1 เครื่อง · 70 % · 10:00–14:00 · 3 เพลง พัก 10 นาที");

  const a = await appMusic(page, "CU", busA);
  expect(a.playback).toEqual({ enabled: true, default_volume_pct: 70, volume_set_at: expect.any(String), hours: [{ start: "10:00", end: "14:00" }], tracks_per_set: 3, rest_minutes: 10 });
  expect(a.tracks.length).toBeGreaterThan(0);
  const b = await appMusic(page, "CU", busB);
  expect(b.playback.enabled).toBe(false);
  // เครื่องที่ไม่ได้เลือกยังได้รายการเพลง (เก็บไฟล์ไว้ แค่ไม่เล่น)
  expect(b.tracks.length).toBe(a.tracks.length);
  // จอป้าย (ไม่มี x-device-id) ตามสวิตช์โครงการ
  expect((await appMusic(page, "CU")).playback.enabled).toBe(true);
  expect((await appMusic(page, "KU")).playback).toMatchObject({ enabled: true, default_volume_pct: 50, volume_set_at: null });

  // ปิดเพลงของโครงการ → ทุกเครื่องและจอป้ายไม่เล่น · ระดับเสียงไม่ได้เปลี่ยน = ไม่ส่งซ้ำ
  await page.reload();
  await panel.locator("summary").click();
  await expect(panel.getByRole("checkbox", { name: nameA })).toBeChecked();
  await panel.getByRole("checkbox", { name: "เปิดเพลงในโครงการนี้" }).uncheck();
  await Promise.all([saved(page, "PUT"), panel.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  await expect(panel.getByTestId("music-settings-summary")).toHaveText("ปิดเพลง");
  for (const id of [busA, busB, undefined]) {
    const m = await appMusic(page, "CU", id);
    expect(m.playback.enabled).toBe(false);
    expect(m.playback.volume_set_at).toBe(a.playback.volume_set_at);
  }

  // เปิดกลับ ทุกเครื่อง
  await panel.getByRole("checkbox", { name: "เปิดเพลงในโครงการนี้" }).check();
  await panel.getByRole("radio", { name: "ทุกเครื่อง" }).check();
  await Promise.all([saved(page, "PUT"), panel.getByRole("button", { name: "บันทึกการตั้งค่า" }).click()]);
  expect((await appMusic(page, "CU", busB)).playback.enabled).toBe(true);

  await page.goto("/audit?entity=music_settings");
  await expect(page.getByRole("row").filter({ hasText: "ตั้งค่าเพลง" }).first()).toBeVisible();
});

test.describe("ผู้ดูแลโครงการ", () => {
  test.use({ storageState: authFile("projectAdmin") });
  test("เข้าหน้าเพลง / API เพลงไม่ได้", async ({ page }) => {
    expect((await page.goto("/music"))?.status()).toBe(404);
    expect((await page.request.get("/api/admin/music")).status()).toBe(403);
  });
});
