import { Prisma } from "@cinepixo/db";

/**
 * `released()` from lib/release.ts for raw SQL, where the film's alias is `m`.
 * Everything that counts what people have made uses it: with films dated into
 * next year in the library, "their fourteenth film" must not include two that
 * nobody has seen.
 */
export const OUT = Prisma.sql`m."releaseDate" <= now() AND m."releaseDate" <> date_trunc('year', now())::date`;
