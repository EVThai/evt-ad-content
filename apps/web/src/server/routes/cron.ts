import { Hono } from "hono";
import { env } from "../env";
import { safeEqual } from "../crypto";
import { JOBS, type JobName } from "../jobs";

export const cronRoutes = new Hono().get("/:job", async (c) => {
  const auth = c.req.header("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.cronSecret()}`)) return c.json({ error: "unauthorized" }, 401);
  const name = c.req.param("job");
  if (!(name in JOBS)) return c.json({ error: "unknown_job" }, 404);
  const started = Date.now();
  const result = await JOBS[name as JobName]();
  return c.json({ job: name, ms: Date.now() - started, result });
});
