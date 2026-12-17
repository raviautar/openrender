import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";

export const metadata: Metadata = { title: "Sign in", description: "Sign in to your OpenRender renders." };

export default function SignIn() {
  return <AuthShell mode="signin" />;
}
