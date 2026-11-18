import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { evtOfficeEnabled } from "@/server/evt-office";
import { currentUser, safeNextPath } from "@/server/page-auth";
import { AuthCard } from "../auth-card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "เข้าสู่ระบบ · EVT Ad Content" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await currentUser()) redirect(next);
  return (
    <AuthCard title="EVT Ad Content" subtitle="ระบบบริหารโฆษณาและคอนเทนต์ · เข้าสู่ระบบหลังบ้าน">
      <LoginForm next={next} evtMode={evtOfficeEnabled()} />
    </AuthCard>
  );
}
