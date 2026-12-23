import type { Metadata } from "next";
import { NotFoundBody } from "@/components/NotFoundBody";
import { SiteFrame } from "@/components/SiteFrame";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <SiteFrame>
      <NotFoundBody />
    </SiteFrame>
  );
}
