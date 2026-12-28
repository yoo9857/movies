/**
 * One slip of the finger, when what it made is a word too.
 *
 * Near spellings used to join a search only when nothing much matched, so
 * "load" found Herbie: Fully Loaded and never The Lord of the Rings. Here a
 * typed word one letter away from a word in a far better known title is read
 * both ways.
 */
export interface Title {
  /** As `search_key` returns it: folded, with a space at each end. */
  key: string;
  links: number;
}

/** One letter added, dropped, changed, or two neighbours swapped. */
export function oneSlip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (a.length !== b.length) {
    const [short, long] = a.length < b.length ? [a, b] : [b, a];
    return short.slice(i) === long.slice(i + 1);
  }
  if (a.slice(i + 1) === b.slice(i + 1)) return true;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/**
 * Other readings of the words, best known first, each reaching a title with at
 * least `atLeast` links. The first letter is taken as meant: it is the one
 * people get right, and without it "load" is also "road" and "toad".
 */
export function otherReadings(words: string[], titles: readonly Title[], atLeast: number, take = 2): string[][] {
  const best = new Map<string, { words: string[]; links: number }>();
  for (const { key, links } of titles) {
    if (links < atLeast) continue;
    const has = (w: string) => key.includes(` ${w}`);
    for (const [i, word] of words.entries()) {
      if (word.length < 4 || !/^[a-z]+$/.test(word)) continue;
      if (!words.every((w, j) => j === i || has(w))) continue;
      for (const candidate of key.split(" ")) {
        // "lords" is "lord" with more typed, not a slip.
        if (candidate.length < 3 || candidate[0] !== word[0] || candidate.startsWith(word)) continue;
        if (!oneSlip(word, candidate)) continue;
        const reading = words.with(i, candidate);
        const id = reading.join(" ");
        if ((best.get(id)?.links ?? 0) < links) best.set(id, { words: reading, links });
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => b.links - a.links)
    .slice(0, take)
    .map((r) => r.words);
}
