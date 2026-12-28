import { ApiError } from "@/lib/api";
import { opening } from "@/lib/release";

/**
 * Members score and review films that have been shown. A first screening at a
 * festival counts, because that is the day we store. Admin routes do not ask:
 * a press screening is theirs to vouch for.
 */
export function assertOut(film: { releaseDate: Date | null }) {
  const opens = opening(film.releaseDate);
  if (opens) throw new ApiError(409, `This film is not out yet. ${opens}.`);
}
