// Wikidata's genres and film types, turned into the genres this site filters by.
// Pure, so the mapping can be tested without a network or a database.

/**
 * Being animated is what a film *is* on Wikidata, not a genre it has, so it
 * never came through the genre column: 351 of 124,480 films said Animation on
 * 2026-12-25, and Frozen, Shrek and Finding Nemo were not among them.
 */
export const ANIMATED_TYPES = ["Q202866", "Q29168811", "Q20650540", "Q138796945"] as const;

/**
 * Wikidata's genres are free-form ("buddy film", "film based on literature",
 * "chanbara"), and there are thousands of them. Dropped into Movie.genres they
 * would turn the library's genre filter — and its indexable /movies?genre= URLs
 * — into a list nobody can use.
 *
 * So they are mapped onto the same nineteen the film database uses, which is what
 * the existing rows carry and what the filter UI expects. A genre with no mapping
 * is discarded rather than invented: better a film with two genres than a filter
 * with two thousand.
 */
const CANONICAL = new Set([
  "Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama",
  "Family", "Fantasy", "History", "Horror", "Music", "Mystery", "Romance",
  "Science Fiction", "TV Movie", "Thriller", "War", "Western",
]);

const ALIASES: Record<string, string | string[]> = {
  "science fiction": "Science Fiction",
  "sci fi": "Science Fiction",
  "romantic comedy": "Romance",
  "romantic drama": "Romance",
  "historical drama": "History",
  "historical": "History",
  "biographical": "History",
  "biographical drama": "History",
  "docufiction": "Documentary",
  "documentary": "Documentary",
  "war": "War",
  "spy": "Thriller",
  "psychological thriller": "Thriller",
  "crime": "Crime",
  "crime thriller": "Crime",
  "gangster": "Crime",
  "film noir": "Crime",
  "neo noir": "Crime",
  "musical": "Music",
  "animated": "Animation",
  "anime": "Animation",
  "black comedy": "Comedy",
  "comedy drama": "Comedy",
  "satire": "Comedy",
  "slasher": "Horror",
  "supernatural horror": "Horror",
  "martial arts": "Action",
  "superhero": "Action",
  "spaghetti western": "Western",
  "children s": "Family",
  "coming of age": "Drama",
  "melodrama": "Drama",
  "epic": "Adventure",
  "swashbuckler": "Adventure",
  "fantasy": "Fantasy",
  "detective": "Mystery",
  "whodunit": "Mystery",
  // Added 2026-12-25 from what 9,000 films with no genre here were carrying.
  // "noir" and not only "film noir": the word "film" is gone by the time we look.
  "noir": "Crime",
  "heist": "Crime",
  "yakuza": "Crime",
  "crime comedy": ["Crime", "Comedy"],
  "comedy horror": ["Comedy", "Horror"],
  "zombie comedy": ["Comedy", "Horror"],
  "zombie": "Horror",
  "vampire": "Horror",
  "splatter": "Horror",
  "monster": "Horror",
  "ghost": "Horror",
  "giallo": ["Horror", "Mystery"],
  "action comedy": ["Action", "Comedy"],
  "action thriller": ["Action", "Thriller"],
  "kung fu": "Action",
  "disaster": "Action",
  "comedy thriller": ["Comedy", "Thriller"],
  "political thriller": "Thriller",
  "erotic thriller": "Thriller",
  "romantic thriller": ["Romance", "Thriller"],
  "parody": "Comedy",
  "satirical": "Comedy",
  "mockumentary": "Comedy",
  "screwball comedy": "Comedy",
  "slapstick": "Comedy",
  "comedy of manners": "Comedy",
  "tragicomedy": ["Comedy", "Drama"],
  "musical comedy": ["Music", "Comedy"],
  "concert": "Music",
  "dance": "Music",
  "rumberas": "Music",
  "music documentary": ["Documentary", "Music"],
  "nature documentary": "Documentary",
  "docudrama": "Drama",
  "trial": "Drama",
  "prison": "Drama",
  "period drama": ["History", "Drama"],
  "jidaigeki": "History",
  "partisan": "War",
  "sword and sandal": "Adventure",
  "pirate": "Adventure",
  "treasure hunt": "Adventure",
  "fairy tale": "Fantasy",
  "cinematic fairy tale": "Fantasy",
  "post apocalyptic": "Science Fiction",
  "dystopian": "Science Fiction",
  "science fiction comedy": ["Science Fiction", "Comedy"],
  "science fiction action": ["Science Fiction", "Action"],
};

/** "science fiction film" → "Science Fiction"; unmappable → nothing. */
function canonicalGenres(raw: string): string[] {
  const bare = raw
    .toLowerCase()
    .replace(/\bfilms?\b/g, " ")
    .replace(/\bmovies?\b/g, " ")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!bare) return [];
  const titled = bare.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  if (CANONICAL.has(titled)) return [titled];
  // Own keys only: "constructor" is on every object.
  return Object.hasOwn(ALIASES, bare) ? [ALIASES[bare]].flat() : [];
}

/** Such films do not come in: AdSense does not allow them on a site that carries its ads. */
export const isPornographic = (labels: readonly string[]) =>
  labels.some((l) => /\b(pornograph(ic|y)|porn|hentai)\b/i.test(l));

/** Animation first: it says more about a film than the rest of the list does. */
export function genresOf(labels: readonly string[], types: readonly string[] = []): string[] {
  const animated = types.some((t) => ANIMATED_TYPES.some((q) => t === q || t.endsWith(`/${q}`)));
  return [
    ...new Set([...(animated ? ["Animation"] : []), ...labels.flatMap((l) => canonicalGenres(l))]),
  ].slice(0, 5);
}
