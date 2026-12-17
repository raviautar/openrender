import type { Metadata } from "next";
import { SignOut } from "@/components/SignOut";

export const metadata: Metadata = { title: "Sign out" };

export default function SignOutPage() {
  return (
    <section className="auth-main" style={{ minHeight: "70vh" }}>
      <SignOut />
    </section>
  );
}
