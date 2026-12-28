"use client";

import Link from "next/link";
import { useState } from "react";
import { Poster } from "@/components/Poster";
import { saveLog } from "./FilmLogBox";
import { RateStars } from "./RateStars";

export function RateCard({
  film,
  rating,
}: {
  film: { id: string; slug: string; title: string; image: string | null; year: number | null };
  rating: number | null;
}) {
  const [value, setValue] = useState(rating);
  const [error, setError] = useState<string | null>(null);

  async function rate(next: number) {
    const before = value;
    setValue(next);
    setError(await saveLog(film.id, { rating: next }).then((e) => (e && setValue(before), e)));
  }

  return (
    <li>
      <Link href={`/movies/${film.slug}`} prefetch={false} className="group block">
        <Poster
          path={null}
          image={film.image}
          title={film.title}
          year={film.year}
          sizes="(max-width: 640px) 33vw, 160px"
          className="aspect-2/3 w-full rounded-lg border border-line"
        />
        <span className="mt-1.5 block truncate text-xs group-hover:text-accent">
          {film.title}
          {film.year ? ` (${film.year})` : ""}
        </span>
      </Link>
      <div className="mt-1">
        <RateStars value={value} onRate={rate} label={film.title} small />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </li>
  );
}
