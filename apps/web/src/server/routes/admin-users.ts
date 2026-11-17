// จัดการผู้ใช้หลังบ้าน (super_admin เท่านั้น) — สร้าง / แก้ role, โครงการ, เปิด-ปิด / รีเซ็ตรหัส
// ไม่มีลบบัญชี (audit_logs อ้างถึง) — ใช้ปิดบัญชีแทน · ต้องเหลือ super_admin ที่ใช้งานได้อย่างน้อย 1 คนเสมอ
import { and, count, eq, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { USER_ROLES } from "@evt/ad-shared";
import { audit } from "../audit";
import { destroyUserSessions, requireAdmin, type AdminEnv } from "../auth";
import { isUniqueViolation } from "../db-errors";
import { evtOfficeEnabled } from "../evt-office";
import { hashPassword, temporaryPassword } from "../password";
import { listActiveProjects, listUsers } from "../users";

const s = schema;

const projectCodesSchema = z.array(z.string().min(1).max(50)).max(100);

// โหมดบัญชี evt-office: ระบุ username ของ EVT Staff Portal (ไม่มีรหัสในระบบนี้) · โหมดบัญชีระบบเอง: ระบุอีเมล (ได้รหัสชั่วคราว)
const createSchema = z.object({
  email: z.email().trim().toLowerCase().max(200).optional(),
  evtUsername: z.string().trim().toLowerCase().min(1).max(100).optional(),
  displayName: z.string().trim().min(1).max(100),
  role: z.enum(USER_ROLES),
  projectCodes: projectCodesSchema.default([]),
});

const updateSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  active: z.boolean().optional(),
  projectCodes: projectCodesSchema.optional(),
});

type Db = ReturnType<typeof getDb>;

/** project_admin ต้องมีอย่างน้อย 1 โครงการ และทุกรหัสต้องมีอยู่ใน project_refs · role อื่นไม่ผูกโครงการ */
async function checkProjects(db: Db, role: string, codes: string[]) {
  if (role !== "project_admin") return null;
  const unique = [...new Set(codes)];
  if (!unique.length) return "project_admin ต้องดูแลอย่างน้อย 1 โครงการ";
  const found = await db.select({ code: s.projectRefs.projectCode }).from(s.projectRefs).where(inArray(s.projectRefs.projectCode, unique));
  const missing = unique.filter((c) => !found.some((f) => f.code === c));
  return missing.length ? `ไม่พบโครงการ: ${missing.join(", ")}` : null;
}

async function activeSuperAdmins(db: Db, exceptId: string) {
  const [r] = await db
    .select({ n: count() })
    .from(s.users)
    .where(and(eq(s.users.role, "super_admin"), eq(s.users.active, true), ne(s.users.id, exceptId)));
  return r?.n ?? 0;
}

export const adminUserRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin"]))

  .get("/", async (c) => c.json({ users: await listUsers(), projects: await listActiveProjects() }))

  // สร้างบัญชี — คืนรหัสชั่วคราวครั้งเดียว ผู้ใช้ต้องเปลี่ยนตอน login ครั้งแรก
  .post("/", async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const b = parsed.data;
    const evt = evtOfficeEnabled();
    const ident = evt ? b.evtUsername : b.email;
    if (!ident) return c.json({ error: "invalid_body", message: evt ? "กรุณาระบุชื่อผู้ใช้ EVT Staff Portal" : "กรุณาระบุอีเมล" }, 400);
    const identCol = evt ? s.users.evtUsername : s.users.email;
    const takenMsg = evt ? "ชื่อผู้ใช้นี้มีบัญชีอยู่แล้ว" : "อีเมลนี้มีบัญชีอยู่แล้ว";
    const db = getDb();
    const problem = await checkProjects(db, b.role, b.projectCodes);
    if (problem) return c.json({ error: "invalid_projects", message: problem }, 400);
    const [taken] = await db.select({ id: s.users.id }).from(s.users).where(eq(identCol, ident)).limit(1);
    if (taken) return c.json({ error: "email_taken", message: takenMsg }, 409);

    // บัญชี evt-office ไม่มีรหัสในระบบนี้ · บัญชีระบบเองได้รหัสชั่วคราว ต้องเปลี่ยนตอน login ครั้งแรก
    const password = evt ? null : temporaryPassword();
    const passwordHash = password ? await hashPassword(password) : null;
    const me = c.get("user");
    try {
      const id = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(s.users)
          .values({
            ...(evt ? { evtUsername: ident } : { email: ident }),
            displayName: b.displayName,
            role: b.role,
            passwordHash,
            mustChangePassword: !evt,
          })
          .returning({ id: s.users.id });
        if (b.role === "project_admin")
          await tx.insert(s.userProjects).values([...new Set(b.projectCodes)].map((projectCode) => ({ userId: u.id, projectCode })));
        const projects = b.role === "project_admin" ? ` · โครงการ ${[...new Set(b.projectCodes)].join(", ")}` : "";
        await audit({ userId: me.id, action: "create", entity: "user", entityId: u.id, detail: `role ${b.role}${projects}` }, tx);
        return u.id;
      });
      return c.json({ id, ...(password ? { temporaryPassword: password } : {}) }, 201);
    } catch (e) {
      // สองคำขอสร้างบัญชีเดียวกันพร้อมกัน — ตัวที่สองชน unique
      if (isUniqueViolation(e)) return c.json({ error: "email_taken", message: takenMsg }, 409);
      throw e;
    }
  })

  .patch("/:id", async (c) => {
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const b = parsed.data;
    const id = c.req.param("id");
    const me = c.get("user");
    const db = getDb();
    const [cur] = await db.select().from(s.users).where(eq(s.users.id, id)).limit(1);
    if (!cur) return c.json({ error: "not_found" }, 404);

    const role = b.role ?? cur.role;
    const active = b.active ?? cur.active;
    if (id === me.id && (role !== cur.role || !active))
      return c.json({ error: "cannot_change_self", message: "เปลี่ยน role หรือปิดบัญชีของตัวเองไม่ได้" }, 400);
    if (cur.role === "super_admin" && cur.active && (role !== "super_admin" || !active) && (await activeSuperAdmins(db, id)) === 0)
      return c.json({ error: "last_super_admin", message: "ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน" }, 400);

    // เปลี่ยน role หรือส่งรายการโครงการมา → ตรวจและเขียนรายการโครงการใหม่ทั้งชุด
    const touchProjects = b.role !== undefined || b.projectCodes !== undefined;
    let codes: string[] = [];
    if (touchProjects && role === "project_admin") {
      codes =
        b.projectCodes ??
        (await db.select({ c: s.userProjects.projectCode }).from(s.userProjects).where(eq(s.userProjects.userId, id))).map((r) => r.c);
      const problem = await checkProjects(db, role, codes);
      if (problem) return c.json({ error: "invalid_projects", message: problem }, 400);
    }

    const changes: string[] = [];
    if (b.displayName !== undefined && b.displayName !== cur.displayName) changes.push("ชื่อที่แสดง");
    if (role !== cur.role) changes.push(`role ${cur.role} → ${role}`);
    if (active !== cur.active) changes.push(active ? "เปิดบัญชี" : "ปิดบัญชี");
    if (touchProjects) changes.push(role === "project_admin" ? `โครงการ ${[...new Set(codes)].join(", ")}` : "ไม่ผูกโครงการ");

    await db.transaction(async (tx) => {
      await tx.update(s.users).set({ displayName: b.displayName ?? cur.displayName, role, active }).where(eq(s.users.id, id));
      if (touchProjects) {
        await tx.delete(s.userProjects).where(eq(s.userProjects.userId, id));
        if (role === "project_admin" && codes.length)
          await tx.insert(s.userProjects).values([...new Set(codes)].map((projectCode) => ({ userId: id, projectCode })));
      }
      if (changes.length) await audit({ userId: me.id, action: "update", entity: "user", entityId: id, detail: changes.join(" · ") }, tx);
    });
    // สิทธิ์เปลี่ยน → ให้ login ใหม่ (session เดิมถือสิทธิ์เก่า)
    if (role !== cur.role || !active || touchProjects) await destroyUserSessions(id);
    return c.json({ ok: true });
  })

  // รีเซ็ตรหัส — คืนรหัสชั่วคราวครั้งเดียว · ออกจากระบบทุกเครื่องของบัญชีนั้น
  .post("/:id/reset-password", async (c) => {
    const id = c.req.param("id");
    const me = c.get("user");
    if (evtOfficeEnabled()) return c.json({ error: "managed_by_evt_office", message: "รหัสผ่านจัดการที่ EVT Staff Portal" }, 400);
    if (id === me.id) return c.json({ error: "cannot_change_self", message: "เปลี่ยนรหัสของตัวเองที่หน้าเปลี่ยนรหัสผ่าน" }, 400);
    const db = getDb();
    const password = temporaryPassword();
    const r = await db
      .update(s.users)
      .set({ passwordHash: await hashPassword(password), mustChangePassword: true })
      .where(eq(s.users.id, id))
      .returning({ id: s.users.id });
    if (!r.length) return c.json({ error: "not_found" }, 404);
    await destroyUserSessions(id);
    await audit({ userId: me.id, action: "reset_password", entity: "user", entityId: id });
    return c.json({ temporaryPassword: password });
  });
