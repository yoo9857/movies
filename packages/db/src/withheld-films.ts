import type { PrismaClient } from "./generated/client";

type Db = Pick<PrismaClient, "$transaction">;

/** Everything a film owns, in an order that satisfies the foreign keys. */
const CHILDREN = ["MovieCast", "MovieCrew", "MovieVideo", "MovieImage", "MovieTopic"] as const;

/**
 * Moves films out of the library into WithheldFilm, whole.
 *
 * Not a flag on Movie: some thirty files read that table, and the one that
 * forgot the flag would be the one that showed the film. A film somebody has
 * written about or recorded is left alone, because deleting it would delete that.
 */
export async function withholdFilms(db: Db, qids: readonly string[], reason: string): Promise<number> {
  return db.$transaction(
    async (tx) => {
      const films = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Movie" m WHERE "wikidataId" = ANY(${[...qids]}::text[])
          AND NOT EXISTS (SELECT 1 FROM "Review" r WHERE r."movieId" = m.id)
          AND NOT EXISTS (SELECT 1 FROM "FilmLog" l WHERE l."movieId" = m.id)
          AND NOT EXISTS (SELECT 1 FROM "PostMovie" p WHERE p."movieId" = m.id)
        FOR UPDATE`;
      const ids = films.map((f) => f.id);
      if (ids.length === 0) return 0;
      const children = CHILDREN.map(
        (t) => `'${t}', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]') FROM "${t}" c WHERE c."movieId" = m.id)`,
      ).join(", ");
      const kept = await tx.$executeRawUnsafe(
        `INSERT INTO "WithheldFilm" ("wikidataId", slug, title, reason, data)
         SELECT m."wikidataId", m.slug, m.title, $2, jsonb_build_object('Movie', jsonb_build_array(to_jsonb(m)), ${children})
         FROM "Movie" m WHERE m.id = ANY($1::text[])`,
        ids,
        reason,
      );
      const gone = await tx.$executeRaw`DELETE FROM "Movie" WHERE id = ANY(${ids}::text[])`;
      if (kept !== gone) throw new Error(`Kept ${kept} films but removed ${gone}; nothing was changed`);
      return gone;
    },
    { timeout: 120_000 },
  );
}

/** Puts one film back exactly as it was. False when there is no such film. */
export async function restoreFilm(db: Db, slug: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const found = await tx.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM "WithheldFilm" WHERE slug = ${slug} FOR UPDATE`;
    if (found.length === 0) return false;
    for (const t of ["Movie", ...CHILDREN]) {
      await tx.$executeRawUnsafe(
        `INSERT INTO "${t}" SELECT r.* FROM "WithheldFilm" w,
           jsonb_populate_recordset(NULL::"${t}", w.data->'${t}') r WHERE w.slug = $1`,
        slug,
      );
    }
    await tx.$executeRaw`DELETE FROM "WithheldFilm" WHERE slug = ${slug}`;
    return true;
  });
}
