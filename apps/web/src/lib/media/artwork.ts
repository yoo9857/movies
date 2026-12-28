// Storing a poster or a portrait, in every size the pages ask for.
import sharp from "sharp";
import { IMAGE_SIZES, sizedName, type ImageSize } from "@/lib/image-sizes";
import type { ProcessedImage } from "@/lib/media/image";
import { buildKey, putPublicObject } from "@/lib/media/storage";

/** The smaller sizes, from the full one. Also what the backfill runs. */
export async function artworkSizes(full: Buffer): Promise<Record<ImageSize, Buffer>> {
  const [small, tiny] = await Promise.all([
    sharp(full).resize({ width: IMAGE_SIZES.small, withoutEnlargement: true }).webp({ quality: 78, effort: 5 }).toBuffer(),
    // Blurred once, here. A phone blurring the full poster behind every page spent
    // seconds on it, and the browser took that blur for the page's main content.
    sharp(full).resize({ width: IMAGE_SIZES.tiny }).blur(1.6).webp({ quality: 60, effort: 5 }).toBuffer(),
  ]);
  return { small, tiny };
}

/** Writes the sizes first: once the returned URL exists, so do they. */
export async function putArtwork(kind: "films" | "people", image: ProcessedImage): Promise<string> {
  const key = buildKey(kind, image.ext);
  const sizes = await artworkSizes(image.full.data);
  await Promise.all((Object.keys(sizes) as ImageSize[]).map((size) => putPublicObject(sizedName(key, size)!, sizes[size], "image/webp")));
  return putPublicObject(key, image.full.data, image.contentType);
}
