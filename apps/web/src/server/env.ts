// อ่านค่า env ครั้งเดียว + บอกชัดว่าขาดตัวไหน (ไม่แสดงค่า)
function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`ยังไม่ได้ตั้ง environment variable: ${name}`);
  return v;
}

export const env = {
  r2: () => ({
    accountId: required("R2_ACCOUNT_ID"),
    accessKeyId: required("R2_ACCESS_KEY_ID"),
    secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    bucket: required("R2_BUCKET"),
  }),
  stationApi: () => ({
    baseUrl: required("STATION_API_BASE_URL").replace(/\/+$/, ""),
    apiKey: required("STATION_API_KEY"),
  }),
  cronSecret: () => required("CRON_SECRET"),
  uploadTtl: () => Number(process.env.MEDIA_UPLOAD_URL_TTL ?? 900),
  downloadTtl: () => Number(process.env.MEDIA_DOWNLOAD_URL_TTL ?? 3600),
};
