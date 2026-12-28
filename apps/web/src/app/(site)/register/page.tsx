import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { getCurrentUser } from "@/lib/auth";
import { safeNext } from "@/lib/next-path";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

// Behind a login or a redirect, so it is kept out of the index — `follow`
// stays on so the public pages it links to are still discovered.
export const metadata: Metadata = pageMetadata({
  path: "/register",
  title: "Join",
  description: "Create a CinePixo account and rate the films you have seen.",
  noIndex: true,
});

export default async function RegisterPage(props: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await props.searchParams).next);
  const user = await getCurrentUser();
  if (user) redirect(next ?? "/");
  return (
    <div className="py-12">
      <AuthForm mode="register" next={next} />
    </div>
  );
}
