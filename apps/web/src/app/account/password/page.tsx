// เปลี่ยนรหัสผ่านของตัวเอง — อยู่นอกกลุ่ม (admin) เพราะผู้ที่ใช้รหัสชั่วคราวต้องเข้าได้ก่อนเห็นเมนู
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/page-auth";
import { PASSWORD_MIN } from "@/server/password";
import { AuthCard } from "../../auth-card";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "เปลี่ยนรหัสผ่าน · EVT Ad Content" };

export default async function PasswordPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/password");
  return (
    <AuthCard
      title="เปลี่ยนรหัสผ่าน"
      subtitle={
        user.mustChangePassword ? (
          <span className="text-amber-700">คุณใช้รหัสผ่านชั่วคราวอยู่ กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน</span>
        ) : (
          <>
            {user.displayName} ·{" "}
            <Link href="/" className="text-brand hover:underline">
              กลับหน้าแรก
            </Link>
          </>
        )
      }
    >
      <p className="mb-4 rounded-xl border border-green-100 bg-green-50 p-4 text-xs text-gray-700">
        อย่างน้อย {PASSWORD_MIN} ตัวอักษร มีทั้งตัวอักษรภาษาอังกฤษและตัวเลข · เปลี่ยนแล้วเครื่องอื่นจะออกจากระบบ
      </p>
      <PasswordForm />
    </AuthCard>
  );
}
