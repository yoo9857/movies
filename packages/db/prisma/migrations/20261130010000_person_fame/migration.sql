-- A stored fame signal for name suggestions (see schema.prisma, Person.fame).
-- Filled by `npm run db:person-fame`, not here: the computation walks every
-- credit and belongs in a re-runnable script, not in a one-time migration.
ALTER TABLE "Person" ADD COLUMN "fame" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Person" ADD CONSTRAINT "Person_fame_nonnegative" CHECK ("fame" >= 0);
