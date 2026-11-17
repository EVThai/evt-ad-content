// smoke test ของ login / logout / requireAdmin — รันด้วย PGlite ไม่ต้องมีฐานข้อมูลจริง
// pnpm --filter @evt/ad-web smoke:auth · ทุกบรรทัดต้องเป็น ok
import { PGlite } from "@electric-sql/pglite";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync } from "fs";
import * as schema from "../../../packages/db/src/drizzle/schema";
const pg = new PGlite();
for (const st of readFileSync(new URL("../../../packages/db/drizzle/0000_init.sql", import.meta.url),"utf8").split("--> statement-breakpoint")) await pg.exec(st);
const db = drizzle(pg, { schema }) as any;
(globalThis as any).__evtAdDb = db; // getDb() ใช้ตัวนี้แทน Pool จริง
const { app } = await import("../src/server/app");
const s = schema;
await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const hash = await bcrypt.hash("Passw0rd-12345", 10);
const [pa] = await db.insert(s.users).values([
  { email: "admin@evthai.com", displayName: "Admin", passwordHash: hash, role: "super_admin" },
  { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  { email: "off@evthai.com", displayName: "Off", passwordHash: hash, role: "sales", active: false },
]).returning().then((r: any[]) => [r[1]]);
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });

let fails = 0;
const check = (name: string, cond: boolean) => { console.log(cond ? "ok  " : "FAIL", name); if (!cond) fails++; };
const login = (email: string, password: string) =>
  app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
const cookieOf = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? "";

check("ไม่มี cookie → /me 401", (await app.request("/api/auth/me")).status === 401);
check("รหัสผิด → 401", (await login("admin@evthai.com", "wrong")).status === 401);
check("ไม่มีอีเมลนี้ → 401", (await login("nobody@evthai.com", "Passw0rd-12345")).status === 401);
check("บัญชีปิดใช้ → 401", (await login("off@evthai.com", "Passw0rd-12345")).status === 401);
check("body ผิดรูป → 400", (await app.request("/api/auth/login", { method: "POST", body: "x" })).status === 400);

const ok = await login(" Admin@EVThai.com ", "Passw0rd-12345");
const setCookie = ok.headers.get("set-cookie") ?? "";
check("login ถูก → 200", ok.status === 200);
check("cookie HttpOnly + SameSite=Lax + Path=/", /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie) && /Path=\//.test(setCookie));
const cookie = cookieOf(ok);
const me = await app.request("/api/auth/me", { headers: { cookie } });
check("/me ด้วย cookie → super_admin", me.status === 200 && (await me.json()).role === "super_admin");
const [row] = await db.select().from(s.sessions);
check("DB เก็บ sha256 ไม่ใช่ token", row && !cookie.includes(row.tokenHash) && row.tokenHash.length === 64);

const paMe = await (await app.request("/api/auth/me", { headers: { cookie: cookieOf(await login("pa@evthai.com", "Passw0rd-12345")) } })).json();
check("project_admin ได้ projectCodes = [CU]", JSON.stringify(paMe.projectCodes) === '["CU"]');

await app.request("/api/auth/logout", { method: "POST", headers: { cookie } });
check("logout แล้ว cookie เดิมใช้ไม่ได้", (await app.request("/api/auth/me", { headers: { cookie } })).status === 401);

process.exitCode = fails ? 1 : 0;
