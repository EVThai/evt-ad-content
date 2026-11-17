// เปลี่ยนรหัสผ่านของตัวเอง — อยู่นอกกลุ่ม (admin) เพราะผู้ที่ใช้รหัสชั่วคราวต้องเข้าได้ก่อนเห็นเมนู
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/page-auth";
import { PASSWORD_MIN } from "@/server/password";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "เปลี่ยนรหัสผ่าน · EVT Ad Content" };

export default async function PasswordPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/password");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">เปลี่ยนรหัสผ่าน</h1>
        {user.mustChangePassword ? (
          <p className="mt-1 text-sm text-amber-700">คุณใช้รหัสผ่านชั่วคราวอยู่ กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน</p>
        ) : (
          <p className="mt-1 text-sm text-slate-600">
            {user.displayName} ·{" "}
            <Link href="/" className="underline">
              กลับหน้าแรก
            </Link>
          </p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          อย่างน้อย {PASSWORD_MIN} ตัวอักษร มีทั้งตัวอักษรภาษาอังกฤษและตัวเลข · เปลี่ยนแล้วเครื่องอื่นจะออกจากระบบ
        </p>
        <PasswordForm />
      </div>
    </main>
  );
}
