-- A member's record of one film: a score, a line, a day. One per film each.
CREATE TABLE "FilmLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "movieId" TEXT NOT NULL,
    "rating" DOUBLE PRECISION,
    "note" TEXT,
    "watchedOn" DATE,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FilmLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FilmLog_rating_scale" CHECK ("rating" IS NULL OR ("rating" BETWEEN 0 AND 10 AND "rating" * 2 = floor("rating" * 2))),
    CONSTRAINT "FilmLog_note_meaningful" CHECK ("note" IS NULL OR ("note" ~ '[^[:space:]]' AND char_length("note") <= 200))
);

CREATE UNIQUE INDEX "FilmLog_userId_movieId_key" ON "FilmLog"("userId", "movieId");
CREATE INDEX "FilmLog_movieId_isPublic_updatedAt_idx" ON "FilmLog"("movieId", "isPublic", "updatedAt" DESC);
CREATE INDEX "FilmLog_userId_updatedAt_idx" ON "FilmLog"("userId", "updatedAt" DESC);

ALTER TABLE "FilmLog" ADD CONSTRAINT "FilmLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FilmLog" ADD CONSTRAINT "FilmLog_movieId_fkey" FOREIGN KEY ("movieId") REFERENCES "Movie"("id") ON DELETE CASCADE ON UPDATE CASCADE;
