/**
 * What the writing page tells a member who has seen a film and not written
 * about one before. Questions, not a template: a template would make every
 * review read the same.
 */
export const REVIEW_QUESTIONS = [
  {
    ask: "Which scene stayed with you?",
    why: "Describe it so someone who has not seen the film can picture it.",
  },
  {
    ask: "What worked, and what did not?",
    why: "Point to the moment you noticed. A line, a cut, a performance.",
  },
  {
    ask: "Who should watch it?",
    why: "Say who would love it and who should skip it. That is what people search for.",
  },
] as const;

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Advice about a title, or null when it already says something. It never
 * blocks publishing: "so..?" is a poor title and still the author's to choose.
 */
export function titleAdvice(title: string, filmTitle: string | null | undefined): string | null {
  const t = fold(title);
  if (!title.trim()) return null;
  if (filmTitle && (t === fold(filmTitle) || t === `${fold(filmTitle)} review`)) {
    return "The film's name is added for you. Use the title for what you think of it.";
  }
  // Scripts without spaces say a lot in one "word"; only short ones are flagged.
  if (t.split(" ").length < 3 && t.replace(/ /g, "").length < 14) {
    return "Try a title that gives your opinion. It is the first thing people read in search.";
  }
  return null;
}

/**
 * The review's title for a browser tab and a search result. People search for
 * the film, and a headline such as "The Tree at the End" never names it.
 */
export function reviewSearchTitle(title: string, film: string, year: number | null): string {
  const t = fold(title);
  if (` ${t} `.includes(` ${fold(film)} `)) return title;
  return `${film}${year ? ` (${year})` : ""} review: ${title}`;
}
