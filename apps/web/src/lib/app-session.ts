// Sessions for the app: an opaque token in `Authorization: Bearer`, kept in the
// device's keychain, with only its hash in the database.
import { prisma } from "@cinepixo/db";
import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";

const DAY = 86_400_000;
/** Six months from the last visit, not from signing in. */
const TTL_DAYS = 180;
/** Devices per member. The oldest goes when an eleventh signs in. */
const MAX_DEVICES = 10;

const PREFIX = "cpx_";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The token in an Authorization header, if it is one of ours. */
export function bearerToken(header: string | null | undefined): string | null {
  return /^Bearer (cpx_[A-Za-z0-9_-]{43})$/.exec(header ?? "")?.[1] ?? null;
}

export async function createAppSession(userId: string, device?: string): Promise<string> {
  const token = PREFIX + randomBytes(32).toString("base64url");
  const now = Date.now();
  await prisma.$transaction(async (tx) => {
    await tx.appSession.deleteMany({ where: { userId, expiresAt: { lt: new Date(now) } } });
    const extra = await tx.appSession.findMany({
      where: { userId },
      orderBy: { lastUsedAt: "desc" },
      skip: MAX_DEVICES - 1,
      select: { id: true },
    });
    if (extra.length > 0) await tx.appSession.deleteMany({ where: { id: { in: extra.map((s) => s.id) } } });
    await tx.appSession.create({
      data: { userId, device: device || null, tokenHash: hashToken(token), expiresAt: new Date(now + TTL_DAYS * DAY) },
    });
  });
  return token;
}

/** Whose request this is, by its token. Touches the row at most once a day. */
export async function readAppSession(): Promise<{ sub: string } | null> {
  const token = bearerToken((await headers()).get("authorization"));
  if (!token) return null;
  const session = await prisma.appSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, userId: true, lastUsedAt: true, expiresAt: true },
  });
  const now = Date.now();
  if (!session || session.expiresAt.getTime() < now) return null;
  if (now - session.lastUsedAt.getTime() > DAY) {
    // updateMany: signing out on another device in the same moment is not an error.
    await prisma.appSession.updateMany({
      where: { id: session.id },
      data: { lastUsedAt: new Date(now), expiresAt: new Date(now + TTL_DAYS * DAY) },
    });
  }
  return { sub: session.userId };
}

/** Signs out the device that asks. */
export async function destroyAppSession(): Promise<void> {
  const token = bearerToken((await headers()).get("authorization"));
  if (token) await prisma.appSession.deleteMany({ where: { tokenHash: hashToken(token) } });
}
