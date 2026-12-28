"use client";

// `next/image` asks this for the address of each width it puts in a srcset
// (`images.loaderFile`). Our pictures exist at two useful widths already, on the
// bucket and immutable, so there is nothing to optimise on request, and no cache on
// this server's disk to grow. Anything else is served as it is.
import { IMAGE_SIZES, imageAt } from "@/lib/image-sizes";

export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  return (width <= IMAGE_SIZES.small && imageAt(src, "small")) || src;
}
