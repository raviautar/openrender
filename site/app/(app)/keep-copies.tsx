"use client";

import { useEffect } from "react";
import { keepCopiesFor } from "@/lib/supabase/copies.mjs";

// What another person copied on this browser goes once this person's page is there (copies.mjs).
export function KeepCopies({ who }: { who: string }) {
  useEffect(() => keepCopiesFor(who), [who]);
  return null;
}
