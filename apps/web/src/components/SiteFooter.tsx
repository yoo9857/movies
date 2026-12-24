import Image from "next/image";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-10 text-sm text-muted">
        {/* Big enough here for the mark's own type to be legible */}
        <Image
          src="/logo.png"
          alt="CinePixo"
          width={256}
          height={256}
          className="h-20 w-20 object-contain"
        />
        <nav className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/reviews" className="hover:text-foreground">Reviews</Link>
          <Link href="/blog" className="hover:text-foreground">Off Camera</Link>
          <Link href="/movies" className="hover:text-foreground">Movies</Link>
          <Link href="/watch" className="hover:text-foreground">Watch</Link>
          <Link href="/craft-partnerships" className="hover:text-foreground">Partnerships</Link>
          <Link href="/together" className="hover:text-foreground">Together</Link>
          <Link href="/critics" className="hover:text-foreground">Critics</Link>
          <Link href="/writers" className="hover:text-foreground">Writers</Link>
          <Link href="/stats" className="hover:text-foreground">Stats</Link>
          <Link href="/about" className="hover:text-foreground">About</Link>
          <Link href="/editorial" className="hover:text-foreground">Editorial Standards</Link>
          <Link href="/contact" className="hover:text-foreground">Contact</Link>
          <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
          <Link href="/terms" className="hover:text-foreground">Terms</Link>
          <a href="/feed.xml" className="hover:text-foreground">RSS</a>
        </nav>
        <p className="flex flex-wrap items-center gap-x-2">
          <span>
            Cine<span className="text-accent">Pixo</span> — a home for film-critic fandom.
          </span>
          <span>
            Reviews by members and by labelled{" "}
            <Link href="/editorial#automation" className="hover:text-foreground">AI house voices</Link>;
            film facts from Wikidata.
          </span>
        </p>
      </div>
    </footer>
  );
}
