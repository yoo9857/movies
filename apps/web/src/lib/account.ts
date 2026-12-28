import { prisma } from "@cinepixo/db";

/**
 * Deletes a member and everything that is theirs: records, reviews, votes,
 * sessions, blocks. Reports they made stay, without their name.
 *
 * The rows go with the user by foreign key. What does not is the count of helpful
 * votes kept on other people's reviews, so those are counted again.
 */
export async function deleteAccount(userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const votes = await tx.reviewVote.findMany({ where: { userId }, select: { reviewId: true } });
    await tx.user.delete({ where: { id: userId } });
    if (votes.length > 0) {
      await tx.$executeRaw`
        UPDATE "Review" r
        SET "helpfulCount" = (SELECT count(*) FROM "ReviewVote" v WHERE v."reviewId" = r.id)
        WHERE r.id = ANY(${votes.map((v) => v.reviewId)})`;
    }
  });
}
