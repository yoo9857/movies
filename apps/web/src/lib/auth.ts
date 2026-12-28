// Data Access Layer auth — the real security boundary.
// Per CVE-2025-29927's lesson, proxy/middleware is convenience only:
// every protected route handler and page calls these functions directly.
import { prisma, type User } from "@cinepixo/db";
import { cache } from "react";
import { ApiError } from "./api";
import { readAppSession } from "./app-session";
import { readSession } from "./session";

export type SafeUser = Pick<
  User,
  "id" | "email" | "username" | "displayName" | "bio" | "role" | "avatarUrl"
>;

const safeSelect = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  bio: true,
  role: true,
  avatarUrl: true,
} as const;

// Loads the user fresh from the DB so revoked/demoted accounts lose access
// immediately, even with a still-valid JWT.
// `cache` is per request: the header and the page ask once between them.
export const getCurrentUser = cache(async (): Promise<SafeUser | null> => {
  const session = await readSession();
  if (session) return prisma.user.findUnique({ where: { id: session.sub }, select: safeSelect });
  const app = await readAppSession();
  if (!app) return null;
  const user = await prisma.user.findUnique({ where: { id: app.sub }, select: safeSelect });
  // The desk works on the web. A token that lives on a phone for months opens no
  // admin route, whoever it belongs to.
  return user && { ...user, role: "MEMBER" };
});

export async function requireUser(): Promise<SafeUser> {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "Authentication required");
  return user;
}

export async function requireAdmin(): Promise<SafeUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new ApiError(403, "Admin access required");
  return user;
}

/**
 * Is the viewer the desk? The same DAL check as `requireAdmin`, asked as a
 * question rather than made as a demand — for a page that renders *differently*
 * for an admin instead of refusing the request, which is what a draft blog post
 * preview needs.
 *
 * Deliberately not a shortcut around `requireAdmin`: anything that authorises an
 * action still calls that, so the throwing path remains the only way to permit
 * one. This decides what to render, and nothing else.
 */
export async function isAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  return user?.role === "ADMIN";
}
