import { prisma } from "@cinepixo/db";
import type { ReportTarget } from "@cinepixo/shared";

/** What a report is about, as the reader saw it. Null when it is already gone. */
export async function reportedContent(type: ReportTarget, target: string): Promise<{ id: string; excerpt: string } | null> {
  if (type === "REVIEW") {
    const review = await prisma.review.findFirst({
      where: { slug: target, status: "PUBLISHED" },
      select: { id: true, title: true, author: { select: { username: true } } },
    });
    return review && { id: review.id, excerpt: `@${review.author.username}: ${review.title}` };
  }
  if (type === "FILM_LINE") {
    const line = await prisma.filmLog.findFirst({
      where: { id: target, isPublic: true, note: { not: null } },
      select: { id: true, note: true, user: { select: { username: true } } },
    });
    return line && { id: line.id, excerpt: `@${line.user.username}: ${line.note}` };
  }
  const member = await prisma.user.findUnique({ where: { username: target }, select: { id: true, username: true, displayName: true, bio: true } });
  return member && { id: member.id, excerpt: [`@${member.username}`, member.displayName, member.bio].filter(Boolean).join(" · ").slice(0, 700) };
}

/** Takes the reported thing off the site. A member's account is not removed by a button. */
export async function takeDown(type: ReportTarget, id: string): Promise<void> {
  if (type === "REVIEW") await prisma.review.updateMany({ where: { id }, data: { status: "DRAFT" } });
  else if (type === "FILM_LINE") await prisma.filmLog.updateMany({ where: { id }, data: { note: null } });
  else await prisma.user.updateMany({ where: { id, role: "MEMBER" }, data: { displayName: null, bio: null, avatarUrl: null } });
}
