"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Take it down, or leave it. For admins only; the route checks. */
export function ReportActions({ id, removes }: { id: string; removes: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function decide(remove: boolean) {
    if (remove && !window.confirm(`${removes}?`)) return;
    setBusy(true);
    const res = await fetch(`/api/v1/admin/reports/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remove }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) router.refresh();
    else window.alert("Could not save that. Try again.");
  }

  return (
    <span className="flex gap-4 text-xs">
      <button type="button" disabled={busy} onClick={() => decide(true)} className="text-red-400 hover:text-red-300 disabled:opacity-50">
        {removes}
      </button>
      <button type="button" disabled={busy} onClick={() => decide(false)} className="text-muted hover:text-foreground disabled:opacity-50">
        Leave it
      </button>
    </span>
  );
}
