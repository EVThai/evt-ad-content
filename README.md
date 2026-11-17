# evt-ad-content

ระบบบริหารโฆษณาและคอนเทนต์สำหรับโครงการเดินรถของ EVT — ส่งคอนเทนต์ไปแอปเสียงตามสายและจอป้ายอัจฉริยะ แยกกฎรายโครงการ และมีรายงาน Proof-of-Play

- Stack: Next.js 16 + Hono บน Vercel · Supabase Postgres + Drizzle · Cloudflare R2
- เริ่มต้น / แผนที่โค้ด: [`docs/HANDOFF.md`](docs/HANDOFF.md)
- Roadmap: [`docs/ROADMAP.md`](docs/ROADMAP.md) · Project plan: [`docs/PROJECT-PLAN.md`](docs/PROJECT-PLAN.md) · คิวงาน: [`docs/TASK-QUEUE.md`](docs/TASK-QUEUE.md)
- สถาปัตยกรรม: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

```powershell
pnpm install
copy apps\web\.env.example apps\web\.env.local
pnpm dev   # http://localhost:3010
```
