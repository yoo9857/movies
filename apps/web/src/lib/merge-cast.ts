/**
 * One entry per actor. Two imports each wrote their own row for some films
 * (Parasite listed Song Kang-ho twice, once without his part), and an actor
 * with two parts has two rows by right. The parts are joined; nothing is lost.
 */
export function mergeCast<T extends { personId: string | null; character: string | null }>(
  cast: readonly T[],
): T[] {
  const out: T[] = [];
  const at = new Map<string, number>();
  for (const c of cast) {
    const i = c.personId ? at.get(c.personId) : undefined;
    if (i === undefined) {
      if (c.personId) at.set(c.personId, out.length);
      out.push(c);
      continue;
    }
    const parts = [out[i].character, c.character].filter((p): p is string => Boolean(p?.trim()));
    out[i] = { ...out[i], character: [...new Set(parts)].join(" / ") || null };
  }
  return out;
}
