// Every poster and portrait is stored three times: as it came, 400 pixels wide for
// grids and rails (two columns on a phone), and 32 pixels wide and already blurred for backdrops. The names
// follow from the first, so nothing has to be looked up:
//
//   films/2026/12/<uuid>.webp   <uuid>.small.webp   <uuid>.tiny.webp
//
// `putArtwork` writes all three before anything points at them, and
// `npm run image-sizes` makes the ones that are missing. No Node imports here: the
// image loader runs in the browser too.
export const IMAGE_SIZES = { small: 400, tiny: 32 } as const;
export type ImageSize = keyof typeof IMAGE_SIZES;

/** The width the pipeline stores posters at, and the most a page ever asks for. */
export const FULL_WIDTH = 780;

const ARTWORK = /^(.*\/)?((?:films|people)\/\d{4}\/\d{2}\/[0-9a-f-]{36})\.webp$/;

/** The key or URL of one size of a picture, or null when it is not one we keep sizes of. */
export function sizedName(name: string, size: ImageSize): string | null {
  const m = ARTWORK.exec(name);
  return m ? `${m[1] ?? ""}${m[2]}.${size}.webp` : null;
}

/** The same for a URL on a page. Pictures on the local driver predate the sizes. */
export function imageAt(url: string, size: ImageSize): string | null {
  return url.startsWith("https://") ? sizedName(url, size) : null;
}
