import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";

export const metadata: Metadata = { title: "Get started", description: "Make a free OpenRender account or sign in. No password needed." };

export default function SignUp() {
  return <AuthShell />;
}
