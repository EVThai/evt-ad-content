// แปล error จาก Postgres — drizzle ห่อ error ของ driver ไว้ใน cause
const pgCode = (e: unknown): string | undefined => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code ?? err?.cause?.code;
};

/** ชน unique constraint (เช่น สร้างอีเมล/รหัสอุปกรณ์ซ้ำพร้อมกันสองคำขอ) — ใช้ตอบ 409 แทน 500 */
export const isUniqueViolation = (e: unknown) => pgCode(e) === "23505";
