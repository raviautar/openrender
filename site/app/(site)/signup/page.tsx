import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";

export const metadata: Metadata = { title: "Sign up", description: "Make a free OpenRender account and keep your renders online." };

export default function SignUp() {
  return <AuthShell mode="signup" />;
}
