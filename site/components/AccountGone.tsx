"use client";

import { useEffect, useState } from "react";

/** After deleting an account you land on the home page (?account=deleted): it says that it worked, once. */
export function AccountGone() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("account") !== "deleted") return;
    setOn(true);
    history.replaceState(null, "", location.pathname);
  }, []);
  if (!on) return null;
  return (
    <div role="status" className="notice ok" style={{ maxWidth: 520, margin: "20px auto 0", textAlign: "center" }}>
      Your account and all its renders are deleted. You can make a new one any time.
    </div>
  );
}
