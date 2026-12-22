// เพลงพื้นหลัง (AD-177) — ผู้ดูแลระบบเท่านั้น (ของระบบ ไม่ผูกผู้ลงโฆษณา/โครงการ เหมือนเวอร์ชันแอปและ key แอป)
// อัปโหลดแนวเดียวกับคลังสื่อ: ขอ URL (สร้างแถวสื่อ + เพลง) → browser PUT เข้า R2 → ยืนยันพร้อม sha256 · ไฟล์เสียงของโฆษณายังปิดอยู่ (AD-122)
// แอปได้ playlist ต่อโครงการที่ GET /api/station/projects/:code/music · ตั้งค่าการเล่นต่อโครงการ (AD-178) ที่ /settings/:code
import { randomUUID } from "crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { MUSIC_LIMITS, MUSIC_PLAYBACK_LIMITS, musicPlaybackProblems, musicSpecProblems } from "@evt/ad-shared";
import { audit, diffChanges } from "../audit";
import { requireAdmin, type AdminEnv } from "../auth";
import { getMusicSettings, listMusicDevices, listMusicTracks, nextPosition } from "../music";
import { storage } from "../r2";
import { mediaR2Key, uploadProblem } from "./admin-media";

const s = schema;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const title = z.string().trim().min(1, "กรอกชื่อเพลง").max(200);
const licenseNote = z.string().trim().min(1, "กรอกที่มาของสิทธิ์เปิดเพลงในที่สาธารณะ").max(500);

const uploadSchema = z.object({
  title,
  licenseNote,
  mime: z.string(),
  bytes: z.number().int().positive(),
  originalName: z.string().min(1).max(200),
  durationMs: z.number().int().nonnegative().nullable().optional(),
});

const issues = (e: z.ZodError) => e.issues.map((i) => i.message).join(" · ");

// ตรวจค่าละเอียด (ช่วง/รูปแบบ/คู่กัน) ด้วย musicPlaybackProblems ที่ใช้ร่วมกับหน้าเว็บ
const settingsSchema = z.object({
  enabled: z.boolean(),
  allDevices: z.boolean(),
  installIds: z.array(z.string().regex(UUID, "รหัสเครื่องไม่ถูกต้อง")).max(1000),
  defaultVolumePct: z.number(),
  hours: z.array(z.object({ start: z.string(), end: z.string() })).max(MUSIC_PLAYBACK_LIMITS.maxWindows, `ช่วงเวลาเล่นได้ไม่เกิน ${MUSIC_PLAYBACK_LIMITS.maxWindows} ช่วง`),
  tracksPerSet: z.number().nullable(),
  restMinutes: z.number().nullable(),
  /** ส่งระดับเสียงไปที่เครื่องอีกครั้งแม้ค่าเท่าเดิม (ให้ volume_set_at เปลี่ยน) */
  pushVolume: z.boolean().optional(),
});

async function findProject(code: string) {
  const [p] = await getDb()
    .select({ code: s.projectRefs.projectCode, name: s.projectRefs.name })
    .from(s.projectRefs)
    .where(eq(s.projectRefs.projectCode, code))
    .limit(1);
  return p ?? null;
}

/** เพลงที่ยังไม่ลบ */
async function findTrack(id: string) {
  if (!UUID.test(id)) return null;
  const [r] = await getDb()
    .select({ t: s.musicTracks, m: s.mediaAssets })
    .from(s.musicTracks)
    .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.musicTracks.mediaId))
    .where(and(eq(s.musicTracks.id, id), isNull(s.musicTracks.deletedAt)))
    .limit(1);
  return r ?? null;
}

export const adminMusicRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin"]))

  .get("/", async (c) => c.json({ tracks: await listMusicTracks(), limits: MUSIC_LIMITS }))

  // ─── ตั้งค่าการเล่นต่อโครงการ (AD-178) — แอปได้เป็น playback ใน /api/station/projects/:code/music รอบ sync เพลงถัดไป ───
  .get("/settings/:code", async (c) => {
    const p = await findProject(c.req.param("code"));
    if (!p) return c.json({ error: "not_found", message: "ไม่พบโครงการนี้" }, 404);
    const settings = (await getMusicSettings(getDb(), [p.code])).get(p.code)!;
    return c.json({ settings, devices: await listMusicDevices(getDb(), p.code, settings.installIds), limits: MUSIC_PLAYBACK_LIMITS });
  })

  .put("/settings/:code", async (c) => {
    const parsed = settingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: issues(parsed.error) }, 400);
    const v = parsed.data;
    const problems = musicPlaybackProblems(v);
    if (problems.length) return c.json({ error: "invalid_body", message: problems.join(" · "), problems }, 400);
    const p = await findProject(c.req.param("code"));
    if (!p) return c.json({ error: "not_found", message: "ไม่พบโครงการนี้" }, 404);
    const db = getDb();
    const cur = (await getMusicSettings(db, [p.code])).get(p.code)!;
    const want = [...new Set(v.installIds.map((i) => i.toLowerCase()))].sort();
    // เลือกได้เฉพาะจอในรถของโครงการนี้ (หรือที่เลือกไว้แล้ว — เอาออกได้)
    const devices = await listMusicDevices(db, p.code, [...new Set([...cur.installIds, ...want])]);
    const allowed = new Set(devices.filter((d) => !d.otherProject || cur.installIds.includes(d.installId)).map((d) => d.installId));
    if (want.some((i) => !allowed.has(i))) return c.json({ error: "invalid_device", message: "มีเครื่องที่ไม่ใช่จอในรถของโครงการนี้ — โหลดหน้าใหม่" }, 400);

    const hours = v.hours.map((w) => ({ start: w.start, end: w.end }));
    const now = new Date();
    // ระดับเสียง "ส่งใหม่" เมื่อค่าเปลี่ยนหรือสั่งส่งซ้ำ — แอปใช้ค่านี้เมื่อ volume_set_at เปลี่ยน แล้วคนขับปรับเองต่อได้
    const volumeChanged = v.defaultVolumePct !== cur.defaultVolumePct || v.pushVolume === true;
    const volumeSetAt = volumeChanged ? now : cur.volumeSetAt ? new Date(cur.volumeSetAt) : null;
    const nameOf = new Map(devices.map((d) => [d.installId, d.name]));
    const fmtHours = (h: { start: string; end: string }[]) => (h.length ? h.map((w) => `${w.start}–${w.end}`).join(", ") : "ทั้งวัน");
    const fmtSet = (t: number | null, m: number | null) => (t === null ? "เล่นต่อเนื่อง" : `${t} เพลง พัก ${m} นาที`);
    const before = {
      enabled: cur.enabled,
      allDevices: cur.allDevices,
      installIds: cur.installIds.map((i) => nameOf.get(i) ?? i.slice(0, 8)).sort(),
      defaultVolumePct: cur.defaultVolumePct,
      hours: fmtHours(cur.hours),
      playSet: fmtSet(cur.tracksPerSet, cur.restMinutes),
    };
    const after = {
      enabled: v.enabled,
      allDevices: v.allDevices,
      installIds: want.map((i) => nameOf.get(i) ?? i.slice(0, 8)).sort(),
      defaultVolumePct: v.defaultVolumePct,
      hours: fmtHours(hours),
      playSet: fmtSet(v.tracksPerSet, v.restMinutes),
    };
    const changes = diffChanges(before, after);
    if (!changes && !volumeChanged) return c.json({ ok: true, settings: cur });

    const me = c.get("user");
    await db.transaction(async (tx) => {
      const row = {
        enabled: v.enabled,
        allDevices: v.allDevices,
        defaultVolumePct: v.defaultVolumePct,
        volumeSetAt,
        hours,
        tracksPerSet: v.tracksPerSet,
        restMinutes: v.restMinutes,
        updatedAt: now,
        updatedBy: me.id,
      };
      await tx
        .insert(s.musicProjectSettings)
        .values({ projectCode: p.code, ...row })
        .onConflictDoUpdate({ target: s.musicProjectSettings.projectCode, set: row });
      await tx.delete(s.musicProjectDevices).where(eq(s.musicProjectDevices.projectCode, p.code));
      if (want.length) await tx.insert(s.musicProjectDevices).values(want.map((installId) => ({ projectCode: p.code, installId })));
      await audit(
        {
          userId: me.id,
          action: "update",
          entity: "music_settings",
          entityId: p.code,
          label: `ตั้งค่าเพลง ${p.name} (${p.code})`,
          projectCode: p.code,
          changes: changes ?? { defaultVolumePct: [cur.defaultVolumePct, v.defaultVolumePct] },
          detail: volumeChanged ? `ส่งระดับเสียง ${v.defaultVolumePct} % ไปที่จอในรถ` : null,
        },
        tx,
      );
    });
    return c.json({ ok: true, settings: (await getMusicSettings(db, [p.code])).get(p.code)! });
  })

  .post("/upload-url", async (c) => {
    const parsed = uploadSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: issues(parsed.error) }, 400);
    const b = parsed.data;
    // ชนิด/ขนาด/ความยาว (browser อ่านจาก <audio>) — ตรวจซ้ำที่นี่
    const problems = musicSpecProblems({ mime: b.mime, bytes: b.bytes, durationMs: b.durationMs ?? null });
    if (problems.length) return c.json({ error: "spec_mismatch", message: problems.join(" · "), problems }, 400);

    const me = c.get("user");
    const mediaId = randomUUID();
    const key = mediaR2Key(mediaId, b.mime);
    // ขอ URL ก่อนบันทึก — ถ้าที่เก็บไฟล์ใช้ไม่ได้ จะไม่มีแถวค้าง
    const uploadUrl = await storage.presignUpload(key, b.mime);
    const db = getDb();
    const trackId = await db.transaction(async (tx) => {
      // advertiser_id = null — เพลงเป็นของระบบ
      await tx.insert(s.mediaAssets).values({
        id: mediaId,
        r2Key: key,
        kind: "audio",
        mime: b.mime,
        originalName: b.originalName,
        bytes: b.bytes,
        durationMs: b.durationMs ?? null,
        uploadedBy: me.id,
      });
      const [t] = await tx
        .insert(s.musicTracks)
        .values({ mediaId, title: b.title, licenseNote: b.licenseNote, createdBy: me.id })
        .returning({ id: s.musicTracks.id });
      return t.id;
    });
    return c.json({ trackId, mediaId, uploadUrl, headers: { "Content-Type": b.mime } });
  })

  // ยืนยันว่าอัปโหลดครบ (ขนาดใน R2 ตรง) แล้วบันทึก sha256 = เพลงพร้อมให้แอป
  .post("/:id/complete", async (c) => {
    const body = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const r = await findTrack(c.req.param("id"));
    if (!r || r.m.sha256 || r.m.deletedAt) return c.json({ error: "not_found" }, 404);
    const problem = await uploadProblem(r.m.r2Key, r.m.bytes);
    if (problem) return c.json(problem, 409);
    await getDb().update(s.mediaAssets).set({ sha256: body.data.sha256 }).where(eq(s.mediaAssets.id, r.m.id));
    await audit({
      userId: c.get("user").id,
      action: "create",
      entity: "music_track",
      entityId: r.t.id,
      label: r.t.title,
      detail: `${r.m.originalName.slice(0, 100)} · ${r.m.bytes} bytes · ${Math.round((r.m.durationMs ?? 0) / 1000)} s · สิทธิ์: ${r.t.licenseNote.slice(0, 200)}`,
    });
    return c.json({ ok: true });
  })

  .patch("/:id", async (c) => {
    const parsed = z.object({ title: title.optional(), licenseNote: licenseNote.optional() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: issues(parsed.error) }, 400);
    const r = await findTrack(c.req.param("id"));
    if (!r) return c.json({ error: "not_found" }, 404);
    const v = parsed.data;
    const changes: Record<string, [unknown, unknown]> = {};
    if (v.title !== undefined && v.title !== r.t.title) changes.title = [r.t.title, v.title];
    if (v.licenseNote !== undefined && v.licenseNote !== r.t.licenseNote) changes.licenseNote = [r.t.licenseNote, v.licenseNote];
    if (!Object.keys(changes).length) return c.json({ ok: true });
    await getDb()
      .update(s.musicTracks)
      .set({ ...(changes.title ? { title: v.title } : {}), ...(changes.licenseNote ? { licenseNote: v.licenseNote } : {}) })
      .where(eq(s.musicTracks.id, r.t.id));
    await audit({ userId: c.get("user").id, action: "update", entity: "music_track", entityId: r.t.id, label: v.title ?? r.t.title, changes });
    return c.json({ ok: true });
  })

  // โครงการที่เล่นเพลงนี้ — โครงการใหม่ต่อท้าย playlist · เอาออก = ลบจาก playlist ของโครงการนั้น
  .put("/:id/projects", async (c) => {
    const parsed = z.object({ projects: z.array(z.string().min(1).max(50)).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const r = await findTrack(c.req.param("id"));
    if (!r) return c.json({ error: "not_found" }, 404);
    const want = [...new Set(parsed.data.projects)];
    const db = getDb();
    if (want.length) {
      const known = await db.select({ code: s.projectRefs.projectCode }).from(s.projectRefs).where(inArray(s.projectRefs.projectCode, want));
      if (known.length !== want.length) return c.json({ error: "invalid_project", message: "ไม่พบบางโครงการ" }, 400);
    }
    const before = await db.select({ code: s.musicTrackProjects.projectCode }).from(s.musicTrackProjects).where(eq(s.musicTrackProjects.trackId, r.t.id));
    const had = before.map((b) => b.code).sort();
    const added = want.filter((p) => !had.includes(p));
    const removed = had.filter((p) => !want.includes(p));
    if (!added.length && !removed.length) return c.json({ ok: true });
    await db.transaction(async (tx) => {
      if (removed.length)
        await tx.delete(s.musicTrackProjects).where(and(eq(s.musicTrackProjects.trackId, r.t.id), inArray(s.musicTrackProjects.projectCode, removed)));
      for (const p of added) await tx.insert(s.musicTrackProjects).values({ trackId: r.t.id, projectCode: p, position: await nextPosition(tx, p) });
    });
    await audit({
      userId: c.get("user").id,
      action: "update",
      entity: "music_track",
      entityId: r.t.id,
      label: r.t.title,
      changes: { projects: [had, [...want].sort()] },
      detail: [added.length && `เพิ่มใน ${added.join(", ")}`, removed.length && `เอาออกจาก ${removed.join(", ")}`].filter(Boolean).join(" · "),
    });
    return c.json({ ok: true });
  })

  // เรียง playlist ของโครงการ — ส่ง track id ทั้งหมดของโครงการตามลำดับใหม่ (ขาด/เกิน = 409 ให้โหลดหน้าใหม่)
  .put("/playlists/:code", async (c) => {
    const code = c.req.param("code");
    const parsed = z.object({ trackIds: z.array(z.string().regex(UUID)).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const ids = parsed.data.trackIds.map((i) => i.toLowerCase());
    const db = getDb();
    const current = await db
      .select({ id: s.musicTrackProjects.trackId, position: s.musicTrackProjects.position, title: s.musicTracks.title })
      .from(s.musicTrackProjects)
      .innerJoin(s.musicTracks, eq(s.musicTracks.id, s.musicTrackProjects.trackId))
      .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.musicTracks.mediaId))
      // ชุดเดียวกับที่หน้าเว็บเห็น (listMusicTracks) — ไม่นับเพลงที่ลบหรือไฟล์ถูกล้างแล้ว
      .where(and(eq(s.musicTrackProjects.projectCode, code), isNull(s.musicTracks.deletedAt), isNull(s.mediaAssets.purgedAt)))
      .orderBy(s.musicTrackProjects.position);
    const cur = current.map((r) => r.id);
    if (new Set(ids).size !== ids.length || ids.length !== cur.length || ids.some((i) => !cur.includes(i)))
      return c.json({ error: "stale", message: "รายการเพลงของโครงการนี้เปลี่ยนไปแล้ว — โหลดหน้าใหม่" }, 409);
    if (ids.every((id, i) => id === cur[i])) return c.json({ ok: true });
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries())
        await tx.update(s.musicTrackProjects).set({ position: i + 1 }).where(and(eq(s.musicTrackProjects.trackId, id), eq(s.musicTrackProjects.projectCode, code)));
    });
    const titleOf = new Map(current.map((r) => [r.id, r.title]));
    await audit({
      userId: c.get("user").id,
      action: "update",
      entity: "music_track",
      entityId: null,
      label: `playlist ${code}`,
      projectCode: code,
      changes: { trackIds: [cur.map((i) => titleOf.get(i)), ids.map((i) => titleOf.get(i))] },
      detail: `เรียงเพลงของโครงการ ${code} ใหม่`,
    });
    return c.json({ ok: true });
  })

  // ฟังตัวอย่างในหลังบ้าน — redirect ไป presigned URL อายุสั้น
  .get("/:id/file", async (c) => {
    const r = await findTrack(c.req.param("id"));
    if (!r?.m.sha256 || r.m.purgedAt) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(r.m.r2Key), 302);
  })

  // ลบแบบ soft: เอาออกจากทุก playlist ทันที · ไฟล์ถูกลบจาก R2 โดย purge-media หลังพ้นระยะเก็บ (MEDIA_DELETE_GRACE_DAYS)
  .delete("/:id", async (c) => {
    const r = await findTrack(c.req.param("id"));
    if (!r) return c.json({ error: "not_found" }, 404);
    const now = new Date();
    const db = getDb();
    const links = await db.select({ code: s.musicTrackProjects.projectCode }).from(s.musicTrackProjects).where(eq(s.musicTrackProjects.trackId, r.t.id));
    await db.transaction(async (tx) => {
      await tx.update(s.musicTracks).set({ deletedAt: now }).where(eq(s.musicTracks.id, r.t.id));
      await tx.delete(s.musicTrackProjects).where(eq(s.musicTrackProjects.trackId, r.t.id));
      await tx.update(s.mediaAssets).set({ deletedAt: now }).where(and(eq(s.mediaAssets.id, r.m.id), isNull(s.mediaAssets.deletedAt)));
    });
    await audit({
      userId: c.get("user").id,
      action: "delete",
      entity: "music_track",
      entityId: r.t.id,
      label: r.t.title,
      detail: links.length ? `เอาออกจาก ${links.map((l) => l.code).join(", ")}` : null,
    });
    return c.json({ ok: true });
  });
