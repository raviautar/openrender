import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";

export const metadata: Metadata = { title: "Get started", description: "Sign in to OpenRender, or make an account. No password." };

export default function SignUp() {
  return <AuthShell />;
}
