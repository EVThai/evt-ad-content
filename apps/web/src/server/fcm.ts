// Firebase Cloud Messaging (HTTP v1) — ใช้ปลุกอุปกรณ์ให้ sync manifest ทันที (ประกาศฉุกเฉิน AD-207)
// PDPA/ความลับ: push มีแค่ {type, reason, id} — ข้อความประกาศไม่ผ่าน Google · อุปกรณ์ดึงเองจาก manifest
// ตั้ง FCM_SERVICE_ACCOUNT_JSON = JSON ของ service account (สิทธิ์ Firebase Cloud Messaging API) แบบ Sensitive บน Vercel
// ไม่ตั้ง = ไม่ส่ง push (อุปกรณ์ได้ประกาศในรอบ sync ปกติ ~15 นาที)
import { createSign } from "crypto";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error("FCM_SERVICE_ACCOUNT_JSON ไม่ครบ (project_id, client_email, private_key)");
  return sa;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

let cached: { token: string; exp: number } | undefined;

/** OAuth access token จาก service account (JWT bearer grant) — cache ไว้จนใกล้หมดอายุ */
async function accessToken(sa: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(sa.private_key.replace(/\\n/g, "\n"));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`ขอ access token ของ FCM ไม่สำเร็จ (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, exp: now + body.expires_in };
  return cached.token;
}

export type PushResult = { configured: boolean; sent: number; failed: number; /** token ที่ FCM บอกว่าใช้ไม่ได้แล้ว — ควรล้างออก */ invalidTokens: string[] };

/** ส่ง data message ไปทุก token (ทีละอัน — FCM v1 ไม่มี multicast) */
async function sendSync(tokens: string[], data: Record<string, string>): Promise<PushResult> {
  const sa = serviceAccount();
  if (!sa) return { configured: false, sent: 0, failed: 0, invalidTokens: [] };
  if (!tokens.length) return { configured: true, sent: 0, failed: 0, invalidTokens: [] };
  const token = await accessToken(sa);
  const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const results = await Promise.all(
    tokens.map(async (t) => {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ message: { token: t, data, android: { priority: "HIGH" } } }),
      }).catch(() => null);
      if (res?.ok) return "sent" as const;
      // 404 UNREGISTERED / 400 INVALID_ARGUMENT = token เสีย
      return res && (res.status === 404 || res.status === 400) ? ("invalid" as const) : ("failed" as const);
    }),
  );
  return {
    configured: true,
    sent: results.filter((r) => r === "sent").length,
    failed: results.filter((r) => r !== "sent").length,
    invalidTokens: tokens.filter((_, i) => results[i] === "invalid"),
  };
}

/** จุดเรียก FCM — test แทนที่ได้โดยไม่ต้องต่อ Google */
export const push = { sendSync };
