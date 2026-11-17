// src/drizzle/schema.ts เป็นต้นฉบับของโครงสร้างฐานข้อมูล
// เปลี่ยนโครงสร้าง: แก้ schema.ts → pnpm db:generate (สร้าง SQL ใน drizzle/) → ตรวจ SQL → pnpm db:migrate
// migrate ต่อผ่าน Supabase Session pooler (port 5432) ด้วย user postgres.<project-ref> — ไม่ใช่ evt_app
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/drizzle/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL! },
});
