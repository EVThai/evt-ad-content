import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, safeNextPath } from "@/server/page-auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "เข้าสู่ระบบ · EVT Ad Content" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNextPath((await searchParams).next);
  if (await currentUser()) redirect(next);
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">EVT Ad Content</h1>
        <p className="mt-1 text-sm text-slate-600">เข้าสู่ระบบหลังบ้าน</p>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
