// Cloudflare R2 ผ่าน S3 API — bucket เป็น private เสมอ เข้าถึงด้วย presigned URL เท่านั้น
// ห้ามใช้ r2.dev ใน production (Cloudflare จำกัด rate และไม่ใช่ช่องทางสำหรับ production)
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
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
  const { client, bucket } = r2();
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), {
    expiresIn: env.uploadTtl(),
  });
}

/** URL ให้อุปกรณ์ดาวน์โหลด */
export async function presignDownload(key: string) {
  const { client, bucket } = r2();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: env.downloadTtl() });
}
