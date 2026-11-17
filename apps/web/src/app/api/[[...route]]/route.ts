// ทุก /api/** วิ่งเข้า Hono app เดียว — โค้ด API แยกอยู่ใน src/server (ย้ายไป project อื่นได้ง่าย)
import { handle } from "hono/vercel";
import { app } from "@/server/app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(app);
export const POST = handle(app);
export const PUT = handle(app);
export const PATCH = handle(app);
export const DELETE = handle(app);
