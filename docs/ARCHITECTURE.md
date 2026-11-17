# EVT Ad Content — Architecture

## ส่วนประกอบ

| ส่วน | ใช้ | หมายเหตุ |
|---|---|---|
| หน้าเว็บ + API | Next.js 16 + Tailwind 4 · Hono ใน `app/api/[[...route]]` | Vercel project เดียว region `sin1` · แยก API project ได้ภายหลัง |
| ฐานข้อมูล | Supabase Postgres (Singapore) + Drizzle | Transaction pooler (6543) + บัญชี `evt_app` · ปิด Data API |
| สื่อ | Cloudflare R2 (S3 API) | bucket private · presigned PUT/GET · Free Tier |
| Login หลังบ้าน | session ของระบบเอง | cookie `evt_ad_session` · DB เก็บ sha256 |
| อุปกรณ์ | device key รายเครื่อง | header `x-device-key` |
| งานเบื้องหลัง | pg_cron + pg_net หรือ Vercel Cron | `/api/cron/:job` + `Bearer CRON_SECRET` |
| ประกาศฉุกเฉิน | FCM | project Firebase เดิมของแอปเสียงตามสาย |
| ข้อมูลโครงการ/สาย/ป้าย | Station API ของ evt-fleet-mangement | sync เป็นตาราง `*_refs` |

## การไหลของข้อมูล

```
[ผู้ดูแล] ─ upload-url ─> API ─ presigned PUT ─> [browser] ─ PUT ─> R2
                          API <─ complete(sha256) ─ [browser]

[อุปกรณ์] ─ GET manifest (If-None-Match) ─> API ─ buildManifest ─> Postgres
          <─ 200 JSON / 304 ─
          ─ GET media/:id ─> API ─ 302 presigned GET ─> R2 (ดาวน์โหลดครั้งเดียว ตรวจ sha256)
          ─ POST play-logs (ชุด) ─> API ─> play_logs ─(cron ทุกชั่วโมง)─> play_daily

[cron] ─ sync-refs ─> Station API ─> project_refs / route_refs / stop_refs / route_stop_refs
```

## ลำดับความสำคัญตอนเล่น

1. ประกาศฉุกเฉิน (`system`)
2. ประกาศชื่อสถานี (TTS ในแอป — ไม่ได้มาจากระบบนี้)
3. ประชาสัมพันธ์โครงการ (`project_pr`)
4. โฆษณา (`network_ad`)
5. filler
