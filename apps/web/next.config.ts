import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // E2E (Playwright) รันเซิร์ฟเวอร์อีกตัวพร้อม `pnpm dev` ได้ — ใช้โฟลเดอร์ build แยก (playwright.config.ts ตั้ง NEXT_DIST_DIR)
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // package ใน monorepo ส่งออกเป็น TypeScript ตรงๆ — ให้ Next compile ให้
  transpilePackages: ["@evt/ad-shared", "@evt/ad-db"],
  turbopack: { root: path.resolve(__dirname, "../..") },
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  poweredByHeader: false,
  async headers() {
    const security = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
    ];
    return [{ source: "/:path*", headers: security }];
  },
};

export default nextConfig;
