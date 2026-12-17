import type { Metadata } from "next";
import { NotFoundBody } from "@/components/NotFoundBody";

export const metadata: Metadata = { title: "Page not found" };

/** Inside the site layout, which already has the nav and footer. */
export default function SiteNotFound() {
  return <NotFoundBody />;
}
