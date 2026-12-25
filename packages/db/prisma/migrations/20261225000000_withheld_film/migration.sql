-- Films taken out of the library, kept whole so that any of them can return
-- (see schema.prisma, WithheldFilm). Additive: no existing row is touched here.
CREATE TABLE "WithheldFilm" (
    "wikidataId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "withheldAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WithheldFilm_pkey" PRIMARY KEY ("wikidataId")
);

CREATE UNIQUE INDEX "WithheldFilm_slug_key" ON "WithheldFilm"("slug");
