/**
 * The house voices: bylines that are not people.
 *
 * Four accounts sign most of the criticism here and none of them is a person.
 * `write-reviews.ts` calls them what they are — fictional critics, each a voice
 * sheet handed to a language model. Until 2026-12 the site did not say so: each
 * had a portrait, a biography and a `Person` node. Google's people-first
 * guidance names exactly that ("fabricating creator profiles … made-up names")
 * as deceptive authorship, and `/editorial` promised a person checked every
 * piece while the review lane published on its own.
 *
 * A pen name is fine; one a reader takes for a human is not. So every surface
 * that prints one of these bylines prints the label too, and structured data
 * attributes the work to the publication. Add a persona, add it here.
 */
export const HOUSE_VOICES = [
  "vera_lindqvist",
  "marcus_reid",
  "amara_osei",
  "dorothy_kwan",
] as const;

export function isHouseVoice(username: string): boolean {
  return (HOUSE_VOICES as readonly string[]).includes(username);
}

/** The short form, beside a byline. */
export const HOUSE_VOICE_LABEL = "AI house voice";

/** The sentence, wherever there is room for one. */
export const HOUSE_VOICE_NOTE =
  "This byline is a CinePixo house voice, not a person: a pen name with a set critical approach, written with AI. First-person lines are part of the voice.";

/**
 * The name to print for a byline anywhere there is no room for the note: lists,
 * cards, feeds, `llms.txt`. A feed reader or an answer engine sees only this.
 */
export function bylineName(user: { username: string; displayName?: string | null }): string {
  const name = user.displayName ?? user.username;
  return isHouseVoice(user.username) ? `${name} (AI)` : name;
}

/**
 * Whether a film's score may be called an aggregate of people's ratings. The
 * page prints one average, so the graph states it only when every rating in it
 * came from a person; four model outputs are not a crowd.
 */
export function ratedByPeople(reviews: { author: { username: string } }[]): boolean {
  return reviews.length > 0 && reviews.every((r) => !isHouseVoice(r.author.username));
}

/**
 * The portrait to show for a byline. The house voices were given photographs
 * of faces; a photograph says "this person exists", so they get the monogram.
 */
export function bylinePortrait(user: { username: string; avatarUrl?: string | null }): string | null {
  return isHouseVoice(user.username) ? null : (user.avatarUrl ?? null);
}
