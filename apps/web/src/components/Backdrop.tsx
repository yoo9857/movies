import Image from "next/image";
import type { CSSProperties } from "react";
import { imageAt } from "@/lib/image-sizes";

/**
 * A film's own artwork as the light behind a page.
 *
 * It asks for the 32-pixel copy, which was blurred when it was stored: some 200 bytes,
 * and no filter for a phone to run. The full poster under `blur-2xl` used to be the
 * largest thing on these pages, so they counted as loaded only once their
 * decoration was (6.6 s on a phone, 2026-12-28).
 */
export function Backdrop({ image, className = "", style }: { image: string; className?: string; style?: CSSProperties }) {
  const tiny = imageAt(image, "tiny");
  return (
    <Image
      src={tiny ?? image}
      alt=""
      fill
      unoptimized
      loading="eager"
      fetchPriority="low"
      style={style}
      className={`object-cover ${tiny ? "scale-110" : "scale-125 blur-2xl"} ${className}`}
    />
  );
}
