"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Closes an account for good. Asks for the password, because a signed-in tab is not a decision. */
export function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-red-400 hover:text-red-300">
        Delete my account…
      </button>
    );
  }

  return (
    <form
      className="max-w-sm space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const res = await fetch("/api/v1/my/account", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password }),
          });
          if (res.ok) {
            router.push("/");
            // The header still says who was signed in.
            router.refresh();
            return;
          }
          setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not delete the account");
        } catch {
          setError("No connection. Nothing was deleted.");
        }
        setBusy(false);
      }}
    >
      <label className="block text-sm" htmlFor="delete-password">
        Your password, to confirm
      </label>
      <input
        id="delete-password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={128}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="w-full rounded-lg border border-line bg-background px-3 py-2"
      />
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <div className="flex gap-4 text-sm">
        <button type="submit" disabled={busy} className="font-semibold text-red-400 hover:text-red-300 disabled:opacity-50">
          {busy ? "Deleting…" : "Delete everything"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-foreground">
          Keep my account
        </button>
      </div>
    </form>
  );
}
