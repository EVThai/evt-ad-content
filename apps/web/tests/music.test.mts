// เพลงพื้นหลัง (AD-177) — playlist ต่อโครงการ (ลำดับ, ไม่ส่งเพลงที่ลบ/อัปโหลดไม่เสร็จ/ถูกล้าง/ของโครงการอื่น)
// API แอป GET /api/station/projects/:code/music + ไฟล์ · หลังบ้าน /api/admin/music (ผู้ดูแลระบบเท่านั้น)
// ไฟล์เพลงไม่ขึ้นในคลังสื่อของผู้ลงโฆษณา · งานล้างสื่อไม่ลบไฟล์ของเพลงที่ยังไม่ลบ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { desc, eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { buildMusicPlaylist } = await import("../src/server/music");
const { purgeMedia } = await import("../src/server/jobs");
const { storage } = await import("../src/server/r2");
const objects = new Map<string, number>();
storage.headObject = async (key: string) => (objects.has(key) ? { bytes: objects.get(key)!, contentType: null } : null);
storage.deleteObject = async (key: string) => void objects.delete(key);

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
const [admin] = await db
  .insert(s.users)
  .values([
    { email: "admin@evthai.com", displayName: "Admin", passwordHash: hash, role: "super_admin" },
    { email: "sales@evthai.com", displayName: "Sales", passwordHash: hash, role: "sales" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ])
  .returning();

const cookieFor = async (email: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const adminC = await cookieFor("admin@evthai.com");
const salesC = await cookieFor("sales@evthai.com");
const paC = await cookieFor("pa@evthai.com");
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: res.status === 302 ? null : await res.json() };
};

let n = 0;
/** เพลงตรงใน DB — sha256 null = อัปโหลดไม่เสร็จ */
async function track(title: string, o: { sha?: string | null; deleted?: boolean; mediaDeleted?: boolean; purged?: boolean; projects?: [string, number][] } = {}) {
  n++;
  const sha = o.sha === undefined ? String(n).padStart(64, "f") : o.sha;
  const [m] = await db
    .insert(s.mediaAssets)
    .values({
      r2Key: `media/2026/12/${crypto.randomUUID()}.mp3`,
      kind: "audio",
      mime: "audio/mpeg",
      originalName: `${title}.mp3`,
      bytes: 1000 + n,
      sha256: sha,
      durationMs: 60_000 * n,
      deletedAt: o.mediaDeleted || o.purged ? new Date() : null,
      purgedAt: o.purged ? new Date() : null,
    })
    .returning();
  const [t] = await db
    .insert(s.musicTracks)
    .values({ mediaId: m.id, title, licenseNote: "royalty-free ทดสอบ", createdBy: admin.id, deletedAt: o.deleted ? new Date() : null })
    .returning();
  for (const [code, position] of o.projects ?? []) await db.insert(s.musicTrackProjects).values({ trackId: t.id, projectCode: code, position });
  return { track: t, media: m };
}

const third = await track("เพลง 3", { projects: [["CU", 30]] });
const first = await track("เพลง 1", { projects: [["CU", 10], ["KU", 2]] });
const second = await track("เพลง 2", { projects: [["CU", 20]] });
await track("ลบแล้ว", { deleted: true, projects: [["CU", 1]] });
await track("อัปโหลดไม่เสร็จ", { sha: null, projects: [["CU", 2]] });
await track("ถูกล้างแล้ว", { purged: true, projects: [["CU", 3]] });
await track("ไฟล์ถูกลบ", { mediaDeleted: true, projects: [["CU", 4]] });
const kuOnly = await track("เฉพาะ KU", { projects: [["KU", 1]] });
await track("ไม่ได้เลือกโครงการ");

const KEY = ((await api("/api/admin/app-keys", "POST", adminC, { label: "music test" })).body as { apiKey: string }).apiKey;
const station = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers: { "x-api-key": KEY, ...headers } });

test("playlist: ตาม position · ไม่มีเพลงที่ลบ/อัปโหลดไม่เสร็จ/ถูกล้าง/ไฟล์ถูกลบ/ของโครงการอื่น", async () => {
  assert.deepEqual(
    (await buildMusicPlaylist(db, "CU")).map((t) => t.title),
    ["เพลง 1", "เพลง 2", "เพลง 3"],
  );
  assert.deepEqual(
    (await buildMusicPlaylist(db, "KU")).map((t) => t.title),
    ["เฉพาะ KU", "เพลง 1"],
  );
  assert.deepEqual(await buildMusicPlaylist(db, "NOPE"), []);
});

test("GET /projects/:code/music: รูปแบบตามสัญญา · media_url คงที่ · ไม่มี key 401 · ไม่มีโครงการ 404 · เครื่องปิดใช้ 403", async () => {
  const res = await station("/api/station/projects/CU/music");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-cache");
  const body = (await res.json()) as { project_code: string; tracks: Record<string, unknown>[] };
  assert.equal(body.project_code, "CU");
  assert.deepEqual(body.tracks[0], {
    track_id: first.track.id,
    title: "เพลง 1",
    mime: "audio/mpeg",
    bytes: first.media.bytes,
    sha256: first.media.sha256,
    duration_ms: first.media.durationMs,
    gain_db: null,
    media_url: `http://localhost/api/station/projects/CU/music/${first.track.id}/file?v=${first.media.sha256!.slice(0, 12)}`,
  });
  assert.deepEqual(
    body.tracks.map((t) => t.track_id),
    [first.track.id, second.track.id, third.track.id],
  );
  assert.equal((await app.request("/api/station/projects/CU/music")).status, 401);
  assert.equal((await station("/api/station/projects/NOPE/music")).status, 404);

  const installId = crypto.randomUUID();
  await db.insert(s.appInstalls).values({ installId, disabledAt: new Date() });
  assert.equal((await station("/api/station/projects/CU/music", { "x-device-id": installId })).status, 403);
});

test("โครงการไม่มีเพลง → 200 tracks: [] · error ของระบบ → 500 ไม่ใช่ []", async () => {
  await db.insert(s.projectRefs).values({ projectCode: "EMPTY", name: "ว่าง" });
  const res = await station("/api/station/projects/EMPTY/music");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    project_code: "EMPTY",
    playback: { enabled: true, default_volume_pct: 50, volume_set_at: null, hours: [], tracks_per_set: null, rest_minutes: null },
    tracks: [],
  });

  const orig = db.select;
  db.select = (...a: unknown[]) => {
    const q = orig.apply(db, a);
    // projectExists ผ่าน แต่ query playlist ล้ม
    if (a.length && a[0] && typeof a[0] === "object" && "trackId" in (a[0] as object)) throw new Error("db down");
    return q;
  };
  try {
    const bad = await station("/api/station/projects/CU/music");
    assert.equal(bad.status, 500);
  } finally {
    db.select = orig;
  }
});

test("ไฟล์เพลง: อยู่ใน playlist ของโครงการ → 302 · ไม่อยู่ / โครงการอื่น / ลบแล้ว → 404", async () => {
  const ok = await station(`/api/station/projects/CU/music/${first.track.id}/file?v=x`);
  assert.equal(ok.status, 302);
  assert.match(ok.headers.get("location") ?? "", new RegExp(first.media.r2Key.split("/").pop()!.replace(".", "\\.")));
  assert.equal((await station(`/api/station/projects/CU/music/${kuOnly.track.id}/file`)).status, 404);
  assert.equal((await station(`/api/station/projects/KU/music/${kuOnly.track.id}/file`)).status, 302);
  assert.equal((await station(`/api/station/projects/CU/music/not-a-uuid/file`)).status, 404);
  assert.equal((await app.request(`/api/station/projects/CU/music/${first.track.id}/file`)).status, 401);
});

test("หลังบ้าน: ผู้ดูแลระบบเท่านั้น", async () => {
  assert.equal((await api("/api/admin/music", "GET", salesC)).status, 403);
  assert.equal((await api("/api/admin/music", "GET", paC)).status, 403);
  assert.equal((await api("/api/admin/music", "GET", "")).status, 401);
  const r = await api("/api/admin/music", "GET", adminC);
  assert.equal(r.status, 200);
  // ไม่แสดงเพลงที่ลบ และไฟล์ที่ถูกล้าง
  const titles = (r.body.tracks as { title: string }[]).map((t) => t.title);
  assert.ok(titles.includes("อัปโหลดไม่เสร็จ"));
  assert.ok(!titles.includes("ลบแล้ว"));
  assert.ok(!titles.includes("ถูกล้างแล้ว"));
});

test("อัปโหลด: ต้องมีที่มาของสิทธิ์ · ชนิด/ขนาด/ความยาวตามสเปก · ยืนยันขนาดใน R2 → อยู่ในรายการ + audit", async () => {
  const body = { title: "เพลงใหม่", licenseNote: "royalty-free จาก X license #1", mime: "audio/mpeg", bytes: 5000, originalName: "new.mp3", durationMs: 180_000 };
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, licenseNote: "  " })).status, 400);
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, mime: "audio/wav" })).body.error, "spec_mismatch");
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, bytes: 31 * 1024 * 1024 })).body.error, "spec_mismatch");
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, durationMs: 21 * 60_000 })).body.error, "spec_mismatch");
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, durationMs: null })).body.error, "spec_mismatch");
  // m4a / aac รับ
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, mime: "audio/mp4", originalName: "a.m4a" })).status, 200);
  assert.equal((await api("/api/admin/music/upload-url", "POST", adminC, { ...body, mime: "audio/aac", originalName: "a.aac" })).status, 200);

  const up = await api("/api/admin/music/upload-url", "POST", adminC, body);
  assert.equal(up.status, 200);
  assert.equal(up.body.headers["Content-Type"], "audio/mpeg");
  const [m] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, up.body.mediaId));
  assert.equal(m.advertiserId, null);
  assert.equal(m.kind, "audio");
  assert.match(m.r2Key, /^media\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.mp3$/);

  const sha = "b".repeat(64);
  assert.equal((await api(`/api/admin/music/${up.body.trackId}/complete`, "POST", adminC, { sha256: sha })).body.error, "not_uploaded");
  objects.set(m.r2Key, 4999);
  assert.equal((await api(`/api/admin/music/${up.body.trackId}/complete`, "POST", adminC, { sha256: sha })).body.error, "size_mismatch");
  objects.set(m.r2Key, 5000);
  assert.equal((await api(`/api/admin/music/${up.body.trackId}/complete`, "POST", adminC, { sha256: sha })).status, 200);
  assert.equal((await api(`/api/admin/music/${up.body.trackId}/complete`, "POST", adminC, { sha256: sha })).status, 404);

  const [log] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "music_track")).orderBy(desc(s.auditLogs.id)).limit(1);
  assert.equal(log.action, "create");
  assert.equal(log.entityLabel, "เพลงใหม่");
  assert.match(log.detail ?? "", /license #1/);
});

test("แก้ชื่อ/สิทธิ์ · เลือกโครงการ (ต่อท้าย playlist) · เรียงลำดับ · ลบ", async () => {
  const id = second.track.id;
  assert.equal((await api(`/api/admin/music/${id}`, "PATCH", adminC, { licenseNote: "" })).status, 400);
  assert.equal((await api(`/api/admin/music/${id}`, "PATCH", adminC, { title: "เพลง 2 (แก้)", licenseNote: "license ใหม่" })).status, 200);
  const [log] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, id)).orderBy(desc(s.auditLogs.id)).limit(1);
  assert.deepEqual(log.changes, { title: ["เพลง 2", "เพลง 2 (แก้)"], licenseNote: ["royalty-free ทดสอบ", "license ใหม่"] });

  // เพิ่ม KU → ต่อท้าย KU
  assert.equal((await api(`/api/admin/music/${id}/projects`, "PUT", adminC, { projects: ["CU", "KU"] })).status, 200);
  assert.deepEqual((await buildMusicPlaylist(db, "KU")).map((t) => t.title), ["เฉพาะ KU", "เพลง 1", "เพลง 2 (แก้)"]);
  assert.equal((await api(`/api/admin/music/${id}/projects`, "PUT", adminC, { projects: ["NOPE"] })).status, 400);

  // เรียงใหม่ — ต้องส่งครบทุกเพลงของโครงการ (รวมที่ยังไม่พร้อม)
  const cuIds = (await db.select({ id: s.musicTrackProjects.trackId }).from(s.musicTrackProjects).innerJoin(s.musicTracks, eq(s.musicTracks.id, s.musicTrackProjects.trackId)).where(eq(s.musicTrackProjects.projectCode, "CU")))
    .map((r) => r.id);
  const readyOrder = [third.track.id, first.track.id, id];
  const notReady = cuIds.filter((x) => !readyOrder.includes(x));
  // ส่งไม่ครบ = 409 (หน้าเก่า)
  assert.equal((await api("/api/admin/music/playlists/CU", "PUT", adminC, { trackIds: readyOrder })).status, 409);
  const liveIds = (await api("/api/admin/music", "GET", adminC)).body.tracks
    .filter((t: { projects: { code: string }[] }) => t.projects.some((p) => p.code === "CU"))
    .map((t: { id: string }) => t.id) as string[];
  const order = [...readyOrder, ...liveIds.filter((x) => !readyOrder.includes(x))];
  assert.ok(notReady.length >= 1);
  assert.equal((await api("/api/admin/music/playlists/CU", "PUT", adminC, { trackIds: order })).status, 200);
  assert.deepEqual((await buildMusicPlaylist(db, "CU")).map((t) => t.trackId), readyOrder);

  // เอาออกจาก CU
  assert.equal((await api(`/api/admin/music/${id}/projects`, "PUT", adminC, { projects: ["KU"] })).status, 200);
  assert.deepEqual((await buildMusicPlaylist(db, "CU")).map((t) => t.trackId), [third.track.id, first.track.id]);

  // ลบ → ไม่อยู่ใน playlist · ไฟล์ 404 · ไฟล์สื่อถูก soft delete รอ purge
  assert.equal((await api(`/api/admin/music/${id}`, "DELETE", adminC)).status, 200);
  assert.deepEqual((await buildMusicPlaylist(db, "KU")).map((t) => t.title), ["เฉพาะ KU", "เพลง 1"]);
  assert.equal((await station(`/api/station/projects/KU/music/${id}/file`)).status, 404);
  const [m] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, second.media.id));
  assert.ok(m.deletedAt);
  assert.equal((await api(`/api/admin/music/${id}`, "DELETE", adminC)).status, 404);
});

test("ไฟล์เพลงไม่ขึ้นในคลังสื่อ และแก้/ลบ/ดูผ่าน /api/admin/media ไม่ได้", async () => {
  const list = await api("/api/admin/media", "GET", adminC);
  assert.equal(list.status, 200);
  assert.equal((list.body.media as { kind: string }[]).filter((m) => m.kind === "audio").length, 0);
  assert.equal((await api(`/api/admin/media/${first.media.id}/preview`, "GET", adminC)).status, 404);
  assert.equal((await api(`/api/admin/media/${first.media.id}`, "DELETE", adminC)).status, 404);
});

test("purge-media: ไม่ลบไฟล์ของเพลงที่ยังไม่ลบ · ลบไฟล์ของเพลงที่ลบแล้วหลังพ้นระยะเก็บ", async () => {
  const old = new Date(Date.now() - 30 * 86400e3);
  // ไฟล์ของเพลงที่ยังใช้อยู่ ถูกทำเครื่องหมายลบโดยไม่ตั้งใจ — ต้องไม่ถูกล้าง
  await db.update(s.mediaAssets).set({ deletedAt: old }).where(eq(s.mediaAssets.id, first.media.id));
  await db.update(s.mediaAssets).set({ deletedAt: old }).where(eq(s.mediaAssets.id, second.media.id));
  objects.set(first.media.r2Key, 1);
  objects.set(second.media.r2Key, 1);
  await purgeMedia();
  const [a] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, first.media.id));
  const [b] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, second.media.id));
  assert.equal(a.purgedAt, null);
  assert.ok(objects.has(first.media.r2Key));
  assert.ok(b.purgedAt);
  assert.ok(!objects.has(second.media.r2Key));
  await db.update(s.mediaAssets).set({ deletedAt: null }).where(eq(s.mediaAssets.id, first.media.id));
});

// ─── ตั้งค่าการเล่นต่อโครงการ (AD-178) ───
const DEFAULT_PLAYBACK = { enabled: true, default_volume_pct: 50, volume_set_at: null, hours: [], tracks_per_set: null, rest_minutes: null };
const musicOf = async (code: string, deviceId?: string) => {
  const res = await station(`/api/station/projects/${code}/music`, deviceId ? { "x-device-id": deviceId } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as { project_code: string; playback: Record<string, unknown>; tracks: unknown[] };
};
const settingsBody = (o: Record<string, unknown> = {}) => ({
  enabled: true,
  allDevices: true,
  installIds: [] as string[],
  defaultVolumePct: 50,
  hours: [] as { start: string; end: string }[],
  tracksPerSet: null as number | null,
  restMinutes: null as number | null,
  ...o,
});
const busA = crypto.randomUUID();
const busB = crypto.randomUUID();
const busKu = crypto.randomUUID();

test("playback: ไม่มีแถวตั้งค่า = ค่าเริ่มต้น (มี/ไม่มี x-device-id)", async () => {
  await db.insert(s.projectRefs).values({ projectCode: "SET", name: "ตั้งค่า" });
  await db.insert(s.appInstalls).values([
    { installId: busA, projectCode: "SET", label: "รถ 1" },
    { installId: busB, assignedProjectCode: "SET", projectCode: "KU", plateNumber: "10-1234" },
    { installId: busKu, projectCode: "KU", model: "Pixel" },
  ]);
  await track("เพลง SET", { projects: [["SET", 1]] });

  assert.deepEqual((await musicOf("SET")).playback, DEFAULT_PLAYBACK);
  assert.deepEqual((await musicOf("SET", busA)).playback, DEFAULT_PLAYBACK);
  // x-device-id ที่ไม่รู้จัก — ทุกเครื่อง = เปิด
  assert.deepEqual((await musicOf("SET", crypto.randomUUID())).playback, DEFAULT_PLAYBACK);
});

test("ตั้งค่า: ผู้ดูแลระบบเท่านั้น · โครงการไม่มี 404 · GET ได้ค่าเริ่มต้น + จอในรถของโครงการ", async () => {
  assert.equal((await api("/api/admin/music/settings/SET", "GET", salesC)).status, 403);
  assert.equal((await api("/api/admin/music/settings/SET", "GET", paC)).status, 403);
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", paC, settingsBody())).status, 403);
  assert.equal((await api("/api/admin/music/settings/NOPE", "GET", adminC)).status, 404);
  assert.equal((await api("/api/admin/music/settings/NOPE", "PUT", adminC, settingsBody())).status, 404);
  const r = await api("/api/admin/music/settings/SET", "GET", adminC);
  assert.equal(r.status, 200);
  assert.deepEqual(
    { ...r.body.settings, updatedAt: null },
    { projectCode: "SET", enabled: true, allDevices: true, defaultVolumePct: 50, volumeSetAt: null, hours: [], tracksPerSet: null, restMinutes: null, installIds: [], updatedAt: null },
  );
  // โครงการที่กำหนดให้ก่อน แล้วค่อยโครงการที่ขอโฆษณาล่าสุด · ชื่อ = ชื่อเครื่อง → เลขทะเบียน → รุ่น
  assert.deepEqual(
    (r.body.devices as { installId: string; name: string }[]).map((d) => `${d.installId}=${d.name}`).sort(),
    [`${busA}=รถ 1`, `${busB}=10-1234`].sort(),
  );
});

test("ตั้งค่า: ตรวจค่า — ระดับเสียง · ช่วงเวลา · จำนวนเพลง/เวลาพักต้องคู่กัน · เครื่องต้องเป็นของโครงการ", async () => {
  const bad = async (o: Record<string, unknown>) => {
    const r = await api("/api/admin/music/settings/SET", "PUT", adminC, settingsBody(o));
    assert.equal(r.status, 400, JSON.stringify(o));
    return r.body as { error: string; message: string };
  };
  await bad({ defaultVolumePct: 101 });
  await bad({ defaultVolumePct: -1 });
  await bad({ defaultVolumePct: 50.5 });
  await bad({ hours: Array.from({ length: 5 }, () => ({ start: "10:00", end: "11:00" })) });
  await bad({ hours: [{ start: "24:00", end: "11:00" }] });
  await bad({ hours: [{ start: "9:00", end: "11:00" }] });
  assert.match((await bad({ hours: [{ start: "10:00", end: "10:00" }] })).message, /ต้องไม่เท่ากัน/);
  assert.match((await bad({ tracksPerSet: 3 })).message, /ครบทั้งคู่/);
  await bad({ restMinutes: 10 });
  await bad({ tracksPerSet: 0, restMinutes: 10 });
  await bad({ tracksPerSet: 51, restMinutes: 10 });
  await bad({ tracksPerSet: 3, restMinutes: 0 });
  await bad({ tracksPerSet: 3, restMinutes: 241 });
  await bad({ installIds: ["not-a-uuid"] });
  assert.equal((await bad({ allDevices: false, installIds: [busKu] })).error, "invalid_device");
  assert.equal((await bad({ allDevices: false, installIds: [crypto.randomUUID()] })).error, "invalid_device");
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, { enabled: true })).status, 400);
  // ยังไม่ได้บันทึกอะไร
  assert.equal((await db.select().from(s.musicProjectSettings)).length, 0);
  // ขอบเขตที่รับ: 4 ช่วง ข้ามเที่ยงคืน 1–50 เพลง 1–240 นาที 0/100 %
  const ok = settingsBody({
    defaultVolumePct: 0,
    hours: [
      { start: "00:00", end: "23:59" },
      { start: "22:00", end: "02:00" },
      { start: "10:00", end: "14:00" },
      { start: "15:00", end: "16:00" },
    ],
    tracksPerSet: 50,
    restMinutes: 240,
  });
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, ok)).status, 200);
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, { ...ok, defaultVolumePct: 100, tracksPerSet: 1, restMinutes: 1 })).status, 200);
});

test("playback: ค่าตามที่ตั้ง · เลือกเครื่อง → enabled ต่อเครื่อง · จอป้าย (ไม่มี x-device-id) ตามสวิตช์โครงการ · ปิด = tracks ยังส่ง", async () => {
  const before = await musicOf("SET");
  const set = { allDevices: false, installIds: [busA.toUpperCase()], defaultVolumePct: 70, hours: [{ start: "10:00", end: "14:00" }], tracksPerSet: 3, restMinutes: 10 };
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, settingsBody(set))).status, 200);
  const a = await musicOf("SET", busA);
  assert.equal(typeof a.playback.volume_set_at, "string");
  assert.notEqual(a.playback.volume_set_at, before.playback.volume_set_at);
  assert.deepEqual(a.playback, {
    enabled: true,
    default_volume_pct: 70,
    volume_set_at: a.playback.volume_set_at,
    hours: [{ start: "10:00", end: "14:00" }],
    tracks_per_set: 3,
    rest_minutes: 10,
  });
  assert.equal((await musicOf("SET", busA.toUpperCase())).playback.enabled, true);
  assert.equal((await musicOf("SET", busB)).playback.enabled, false);
  assert.equal((await musicOf("SET", crypto.randomUUID())).playback.enabled, false);
  assert.equal((await musicOf("SET")).playback.enabled, true);
  // เครื่องที่ไม่ได้เลือกยังได้รายการเพลง (เก็บไฟล์ไว้ แค่ไม่เล่น)
  assert.equal((await musicOf("SET", busB)).tracks.length, 1);
  // โครงการอื่นไม่กระทบ
  assert.deepEqual((await musicOf("KU", busB)).playback, DEFAULT_PLAYBACK);

  // ปิดเพลงของโครงการ → ทุกเครื่องรวมจอป้าย enabled = false · tracks ยังส่ง
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, settingsBody({ ...set, enabled: false }))).status, 200);
  for (const id of [busA, busB, undefined]) {
    const m = await musicOf("SET", id);
    assert.equal(m.playback.enabled, false);
    assert.equal(m.tracks.length, 1);
  }
});

test("volume_set_at เปลี่ยนเมื่อระดับเสียงเปลี่ยนหรือสั่งส่งซ้ำเท่านั้น · audit · ลบเครื่อง = หายจากรายการที่เลือก", async () => {
  const base = settingsBody({ allDevices: false, installIds: [busA, busB], defaultVolumePct: 70 });
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, base)).status, 200);
  const t1 = (await musicOf("SET")).playback.volume_set_at;
  // แก้อย่างอื่น ระดับเสียงเท่าเดิม → ไม่ส่งระดับเสียงใหม่
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, { ...base, hours: [{ start: "06:00", end: "09:00" }] })).status, 200);
  assert.equal((await musicOf("SET")).playback.volume_set_at, t1);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await api("/api/admin/music/settings/SET", "PUT", adminC, { ...base, hours: [{ start: "06:00", end: "09:00" }], pushVolume: true })).status, 200);
  const t2 = (await musicOf("SET")).playback.volume_set_at;
  assert.ok(t2 && t2 !== t1);

  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "music_settings")).orderBy(desc(s.auditLogs.id));
  assert.equal(logs[0].action, "update");
  assert.equal(logs[0].projectCode, "SET");
  assert.equal(logs[0].entityLabel, "ตั้งค่าเพลง ตั้งค่า (SET)");
  assert.match(logs[0].detail ?? "", /ส่งระดับเสียง 70 %/);
  assert.ok(logs.some((l) => JSON.stringify(l.changes) === JSON.stringify({ hours: ["ทั้งวัน", "06:00–09:00"] })));
  assert.ok(logs.some((l) => JSON.stringify(l.changes?.installIds) === JSON.stringify([["รถ 1"], ["10-1234", "รถ 1"].sort()])));

  // ลบเครื่อง B (หน้าอุปกรณ์) → หายจากรายการที่เลือก
  await db.delete(s.appInstalls).where(eq(s.appInstalls.installId, busB));
  assert.deepEqual((await api("/api/admin/music/settings/SET", "GET", adminC)).body.settings.installIds, [busA]);
});


