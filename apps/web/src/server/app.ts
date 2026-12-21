import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { getDb } from "@evt/ad-db";
import { adminAdvertiserRoutes } from "./routes/admin-advertisers";
import { adminAppInstallRoutes } from "./routes/admin-app-installs";
import { adminAppKeyRoutes } from "./routes/admin-app-keys";
import { adminAppReleaseRoutes } from "./routes/admin-app-releases";
import { adminApprovalRoutes } from "./routes/admin-approvals";
import { adminCampaignRoutes } from "./routes/admin-campaigns";
import { adminCreativeRoutes } from "./routes/admin-creatives";
import { adminDeviceRoutes } from "./routes/admin-devices";
import { adminEmergencyRoutes } from "./routes/admin-emergency";
import { adminTargetRoutes } from "./routes/admin-targets";
import { adminMediaRoutes } from "./routes/admin-media";
import { adminMusicRoutes } from "./routes/admin-music";
import { adminProjectRoutes } from "./routes/admin-projects";
import { adminReportRoutes } from "./routes/admin-reports";
import { adminAuditRoutes } from "./routes/admin-audit";
import { authRoutes } from "./routes/auth";
import { devStorageRoutes } from "./dev-storage";
import { cronRoutes } from "./routes/cron";
import { deviceRoutes } from "./routes/device";
import { stationRoutes } from "./routes/station";

export const app = new Hono()
  .basePath("/api")
  .use(secureHeaders())
  .onError((err, c) => {
    // ไม่ส่งรายละเอียด error ให้ผู้เรียก — ดูใน Vercel logs
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  })
  .get("/health", async (c) => {
    let db = "ok";
    try {
      await getDb().execute(sql`select 1`);
    } catch {
      db = "error";
    }
    return c.json({ status: db === "ok" ? "ok" : "degraded", db }, db === "ok" ? 200 : 503);
  })
  .route("/auth", authRoutes)
  .route("/device", deviceRoutes)
  .route("/station", stationRoutes)
  .route("/admin/advertisers", adminAdvertiserRoutes)
  .route("/admin/app-installs", adminAppInstallRoutes)
  .route("/admin/app-keys", adminAppKeyRoutes)
  .route("/admin/app-releases", adminAppReleaseRoutes)
  .route("/admin/approvals", adminApprovalRoutes)
  .route("/admin/campaigns", adminCampaignRoutes)
  .route("/admin/campaigns", adminCreativeRoutes)
  .route("/admin/campaigns", adminTargetRoutes)
  .route("/admin/devices", adminDeviceRoutes)
  .route("/admin/emergency", adminEmergencyRoutes)
  .route("/admin/media", adminMediaRoutes)
  .route("/admin/music", adminMusicRoutes)
  .route("/admin/projects", adminProjectRoutes)
  .route("/admin/reports", adminReportRoutes)
  .route("/admin/audit", adminAuditRoutes)
  .route("/cron", cronRoutes)
  .route("/dev-storage", devStorageRoutes);

export type AppType = typeof app;
