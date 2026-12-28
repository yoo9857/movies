/**
 * What a stored release date really says.
 *
 * `Movie.releaseDate` is a day, and "sometime in 2027" is stored as 1 January
 * 2027. Taken literally, a hundred films nobody has seen would open on New
 * Year's Day: they would head the front page's newest films and be offered first
 * to someone looking for a film to review. So a film counts as out when its day
 * has passed and is not this year's placeholder; a real New Year's Day release
 * waits in the same place, which costs it a line on a list and nothing else.
 */
const newYear = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

/** Prisma filter for `releaseDate`: films that are out, on or after `since`. */
export const releasedSince = (since: Date, now = new Date()) => ({ gte: since, lte: now, not: newYear(now) });

/** The same without a starting point, for counting what somebody has made. */
export const released = (now = new Date()) => ({ lte: now, not: newYear(now) });

/**
 * Prisma filter for `releaseDate`: films still to come. A film dated only to this
 * year is one of them while the year is young, and by summer no longer says so.
 */
export const upcoming = (now = new Date()) =>
  now.getUTCMonth() < 6 ? { OR: [{ releaseDate: { gt: now } }, { releaseDate: newYear(now) }] } : { releaseDate: { gt: now } };

/** Every 1 January an upcoming film can be parked on: this year's and ten more. */
export const yearsOnly = (now = new Date()) =>
  Array.from({ length: 11 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear() + i, 0, 1)));

/** Certainly not out yet. Not the opposite of `isReleased`: "2026" in 2026 is neither. */
export const isAhead = (date: Date | string | null | undefined, now = new Date()): boolean => !!date && new Date(date) > now;

/** "Opens 19 March 2027", "Expected 2027", or null once there is nothing to wait for. */
export function opening(date: Date | string | null | undefined, now = new Date()): string | null {
  if (!isAhead(date, now)) return null;
  const iso = releaseIso(date)!;
  if (iso.length === 4) return `Expected ${iso}`;
  return `Opens ${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
}

/** Has the film opened, as far as its date can say? */
export function isReleased(date: Date | string | null | undefined, now = new Date()): boolean {
  if (!date) return false;
  const day = new Date(date);
  return day <= now && day.getTime() !== newYear(now).getTime();
}

/**
 * The date as something to publish: a day, or only the year when a year is all
 * that is known. The page prints the year, so that is never less than it shows.
 */
export function releaseIso(date: Date | string | null | undefined): string | undefined {
  if (!date) return undefined;
  const day = new Date(date);
  if (Number.isNaN(day.getTime())) return undefined;
  const iso = day.toISOString().slice(0, 10);
  return iso.endsWith("-01-01") ? iso.slice(0, 4) : iso;
}
