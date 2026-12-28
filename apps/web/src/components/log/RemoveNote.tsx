"use client";

import { useRouter } from "next/navigation";

/** For admins only; the route checks. */
export function RemoveNote({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        if (!window.confirm("Remove this member's line?")) return;
        const res = await fetch(`/api/v1/admin/film-logs/${id}`, { method: "DELETE" });
        if (res.ok) router.refresh();
        else window.alert("Could not remove it");
      }}
      className="text-xs text-red-400 hover:text-red-300"
    >
      Remove
    </button>
  );
}
