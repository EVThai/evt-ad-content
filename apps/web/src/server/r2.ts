// Cloudflare R2 ผ่าน S3 API — bucket เป็น private เสมอ เข้าถึงด้วย presigned URL เท่านั้น
// ห้ามใช้ r2.dev ใน production (Cloudflare จำกัด rate และไม่ใช่ช่องทางสำหรับ production)
// local ที่ไม่ได้ตั้ง R2 → เก็บไฟล์ในเครื่องแทน (dev-storage.ts)
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, NotFound, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { devDelete, devHead, devStorageEnabled, devUrl } from "./dev-storage";
import { env } from "./env";

let client: S3Client | undefined;
function r2() {
  const c = env.r2();
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${c.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
  });
  return { client, bucket: c.bucket };
}

/** URL ให้ browser PUT ไฟล์ตรงเข้า R2 (ต้องตั้ง CORS ที่ bucket ให้ origin ของหลังบ้าน) */
export async function presignUpload(key: string, contentType: string) {
  if (devStorageEnabled()) return devUrl(key);
  const { client, bucket } = r2();
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), {
    expiresIn: env.uploadTtl(),
  });
}

/** URL ให้อุปกรณ์ดาวน์โหลด / หลังบ้านดูตัวอย่าง */
export async function presignDownload(key: string) {
  if (devStorageEnabled()) return devUrl(key);
  const { client, bucket } = r2();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: env.downloadTtl() });
}

/** ขนาด/ชนิดของ object จริงใน R2 · null = ไม่มี object (ยังไม่ได้อัปโหลด) */
export async function headObject(key: string) {
  if (devStorageEnabled()) return devHead(key);
  const { client, bucket } = r2();
  try {
    const r = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { bytes: r.ContentLength ?? 0, contentType: r.ContentType ?? null };
  } catch (e) {
    if (e instanceof NotFound || (e as { name?: string }).name === "NotFound") return null;
    throw e;
  }
}

/** ลบ object — ไม่มีอยู่แล้วก็ถือว่าสำเร็จ (S3 DeleteObject เป็น idempotent) */
export async function deleteObject(key: string) {
  if (devStorageEnabled()) return devDelete(key);
  const { client, bucket } = r2();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** จุดเรียก R2 ที่ route/งานเบื้องหลังใช้ — test แทนที่ฟังก์ชันใน object นี้ได้โดยไม่ต้องต่อ R2 จริง */
export const storage = { presignUpload, presignDownload, headObject, deleteObject };
