-- When a person read an archived post against its sources and accepted it
-- (see schema.prisma, Post.reviewedAt). Null on every existing row: nothing
-- leaves the news archive by migration, only by somebody's decision.
ALTER TABLE "Post" ADD COLUMN "reviewedAt" TIMESTAMPTZ(3);
