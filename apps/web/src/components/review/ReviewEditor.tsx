"use client";

import { countWords, readingMinutes } from "@cinepixo/shared/text";
import dynamic from "next/dynamic";
import Link from "@/components/Link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { REVIEW_QUESTIONS, titleAdvice } from "@/lib/review-guide";
import { MIN_REVIEW_WORDS, reviewWordCount } from "@/lib/review-index";
import type { UploadedImage } from "./editor/RichEditor";
import { FilmThumb, MoviePicker, type PickerMovie } from "./MoviePicker";
import type { ReviewMedia } from "./ReviewBody";
import { StarPicker } from "./StarPicker";

// The writing surfaces arrive after the page. Tiptap and the markdown renderer
// are most of this screen's JavaScript, and neither is needed to pick a film or
// give a score; on a phone that is the difference between a form that answers
// and one that is still parsing.
const Loading = () => (
  <div
    className="min-h-[calc(50dvh+3.5rem)] animate-pulse rounded-lg border border-line bg-background sm:min-h-[33.5rem]"
    aria-hidden="true"
  />
);
const RichEditor = dynamic(() => import("./editor/RichEditor").then((m) => m.RichEditor), {
  ssr: false,
  loading: Loading,
});
const MarkdownEditor = dynamic(() => import("./MarkdownEditor").then((m) => m.MarkdownEditor), {
  ssr: false,
  loading: Loading,
});
const ReviewBody = dynamic(() => import("./ReviewBody").then((m) => m.ReviewBody), {
  loading: Loading,
});

export interface ReviewDraft {
  slug: string;
  title: string;
  excerpt: string;
  verdict: string;
  content: string;
  rating: number;
  status: "DRAFT" | "PUBLISHED";
  spoilers: "NONE" | "MILD" | "FULL";
  movieId: string;
}

const EMPTY: ReviewDraft = {
  slug: "",
  title: "",
  excerpt: "",
  verdict: "",
  content: "",
  rating: 7,
  status: "DRAFT",
  spoilers: "NONE",
  movieId: "",
};

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .slice(0, 120);
}

/** What autosave files a draft under until its author has chosen a slug. */
const PLACEHOLDER_SLUG = /^draft-.{1,8}-[a-z0-9]+$/;

// 16px on phones: iOS zooms the page into any smaller field and leaves it there.
const input =
  "mt-1 w-full rounded-lg border border-line bg-background px-3 py-2.5 text-base outline-none focus:border-accent sm:text-sm";
const panel = "rounded-xl border border-line bg-surface p-4 sm:p-5";

/* ───────────────────────── the stored local draft ───────────────────────── */

interface StoredDraft {
  at: string;
  draft: ReviewDraft;
  /** Absent on drafts stored before the score could be left open. */
  rated?: boolean;
  /** The server row this text belongs to, so restoring it does not make a second one. */
  id?: string | null;
}

function parseStored(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredDraft;
    if (!parsed?.draft) return null;
    // Only worth offering if there is prose or a headline in it.
    if (!parsed.draft.content?.trim() && !parsed.draft.title?.trim()) return null;
    return parsed;
  } catch {
    return null; // a corrupt draft is simply ignored
  }
}

// `useSyncExternalStore` with a server snapshot of `null` is the sanctioned way
// to read a client-only store: the server and the hydration pass both see "no
// draft", then React re-renders once with the real value. Doing it in an effect
// instead would set state during the commit and cascade a second render.
//
// The snapshot is cached in a ref so it is read exactly once. It must not track
// later writes — we write to this key on every autosave, and a live snapshot
// would pop the "restore?" banner back up in response to our own saving.
const NO_SUBSCRIBE = () => () => {};

/* ─────────────────────────────── the editor ─────────────────────────────── */

type SlugState = "unknown" | "checking" | "free" | "taken" | "invalid";
type Tab = "write" | "preview" | "markdown" | "split";
type Field = "film" | "score" | "title" | "body" | "about" | "slug";

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "write", label: "Write", hint: "Formatting stays formatting" },
  { id: "preview", label: "Preview", hint: "The page as a reader will see it" },
  { id: "markdown", label: "Markdown", hint: "The same review as source" },
  { id: "split", label: "Split", hint: "Source and result side by side" },
];

const SPOILERS: { id: ReviewDraft["spoilers"]; label: string }[] = [
  { id: "NONE", label: "None" },
  { id: "MILD", label: "Minor" },
  { id: "FULL", label: "Full" },
];

export function ReviewEditor({
  movies,
  initial,
  reviewId,
  apiBase = "/api/v1/my/reviews",
  doneHref = "/me/reviews",
  draftSync = true,
  canPublish = true,
  byline,
  initialRated = false,
}: {
  /**
   * Films to seed the picker with: the newest few, plus the one this review is
   * already about. It is **not** the library — the picker searches the server for
   * the rest. Handing over all 118,811 rows is what made every page rendering
   * this editor able to take the site down.
   */
  movies: PickerMovie[];
  initial?: ReviewDraft;
  reviewId?: string;
  apiBase?: string;
  doneHref?: string;
  /**
   * Whether autosave may write to `/api/v1/my/drafts`. That endpoint only
   * touches the caller's own rows, so on the admin edit page — where the review
   * usually belongs to someone else — it answered 404 to every autosave, once
   * every four seconds, forever. Admin pages pass `false`: autosave stays in
   * this browser and Ctrl+S saves in place through the admin API instead.
   */
  draftSync?: boolean;
  /** False when this byline still needs a public biography. */
  canPublish?: boolean;
  /**
   * The signed-in author's public name, on pages where they write as themselves.
   * With it, a missing biography is asked for here and saved on publishing. It
   * used to be a link to the settings page, and 455 of 470 members never got
   * past it (2026-12-25).
   */
  byline?: { displayName: string | null };
  /** `initial.rating` is the member's own score, from their film record. */
  initialRated?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState<ReviewDraft>(initial ?? EMPTY);
  // A score nobody chose is not a score. The column has a default (7), so a
  // draft still sitting on it is asked again rather than published as "very good".
  const [rated, setRated] = useState(
    initialRated || Boolean(reviewId && initial && !(initial.status === "DRAFT" && initial.rating === EMPTY.rating)),
  );
  /**
   * Every film this editor has seen — the seed list, plus anything picked out of
   * a search result. The preview reads the chosen film's trailer and stills from
   * here, because the picker no longer holds the library it could look them up in.
   */
  const [knownMovies, setKnownMovies] = useState<Map<string, PickerMovie>>(
    () => new Map(movies.map((m) => [m.id, m])),
  );
  const [about, setAbout] = useState("");
  const [hasBio, setHasBio] = useState(canPublish);
  const asksAbout = !hasBio && byline !== undefined;
  const blocked = !hasBio && !byline;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(
    Boolean(initial?.slug) && !PLACEHOLDER_SLUG.test(initial!.slug),
  );
  const [tab, setTab] = useState<Tab>("write");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const flushBody = useRef<(() => string | null) | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [serverState, setServerState] = useState<"idle" | "saving" | "saved" | "local">("idle");
  const [restoreHandled, setRestoreHandled] = useState(false);
  const [remoteSlug, setRemoteSlug] = useState<{ slug: string; state: SlugState } | null>(null);
  // Two copies of one fact, on purpose. The ref is read synchronously by the
  // effects and by the beforeunload handler, where a stale render closure would
  // be wrong; the state exists so the "unsaved" badge actually re-renders, which
  // a ref alone cannot make happen.
  const dirty = useRef(false);
  const [isDirty, setIsDirty] = useState(false);
  /** Counts edits, so a save that finishes late knows whether it is still current. */
  const version = useRef(0);
  // Set once the server has a draft row for this piece, so later autosaves
  // update it instead of creating a pile of drafts.
  const draftId = useRef<string | null>(reviewId ?? null);

  // Local autosave key is per-review so a draft and an edit never collide.
  const storeKey = `cinepixo:draft:${reviewId ?? "new"}`;
  // Published reviews are only ever changed through the validated Save path.
  const serverDrafts = draftSync && v.status !== "PUBLISHED";

  const snapshot = useRef<string | null | undefined>(undefined);
  const storedRaw = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => {
      if (snapshot.current === undefined) {
        try {
          snapshot.current = window.localStorage.getItem(storeKey);
        } catch {
          snapshot.current = null; // storage blocked
        }
      }
      return snapshot.current;
    },
    () => null,
  );
  const stored = useMemo(() => parseStored(storedRaw ?? null), [storedRaw]);

  // Offered, never applied silently. The old version overwrote whatever was in
  // the form on mount — which on the edit page meant a stale local copy quietly
  // replacing the saved review, with no way to tell that had happened.
  const offerRestore = stored != null && !restoreHandled;

  // What the slug text alone can tell us, with no round trip.
  const trimmedSlug = v.slug.trim();
  const localSlug: "empty" | "invalid" | "ok" = !trimmedSlug
    ? "empty"
    : /^[a-z0-9]+(-[a-z0-9]+)*$/.test(trimmedSlug)
      ? "ok"
      : "invalid";

  const slugState: SlugState =
    localSlug === "empty"
      ? "unknown"
      : localSlug === "invalid"
        ? "invalid"
        : initial?.slug && trimmedSlug === initial.slug
          ? "free"
          : remoteSlug?.slug === trimmedSlug
            ? remoteSlug.state
            : // debounce window, or a reply for a slug we have since moved past
              "checking";

  const markDirty = useCallback(() => {
    version.current += 1;
    dirty.current = true;
    setIsDirty(true);
    setError(null); // they are acting on it; an answered complaint should not stay
  }, []);

  function set<K extends keyof ReviewDraft>(k: K, value: ReviewDraft[K]) {
    markDirty();
    setV((prev) => ({ ...prev, [k]: value }));
  }

  // Stable, because both writing surfaces memoise on it. Marking dirty is the
  // surface's job (`onTouched`) or happens here for the markdown source.
  const setContent = useCallback((content: string) => {
    setV((prev) => (prev.content === content ? prev : { ...prev, content }));
  }, []);
  const editSource = useCallback(
    (content: string) => {
      markDirty();
      setContent(content);
    },
    [markDirty, setContent],
  );

  /**
   * The draft as of this instant. The visual editor batches typing, so `v` can
   * be a third of a second behind what is on screen; anything that saves asks here.
   */
  function current(): ReviewDraft {
    const content = tab === "write" ? (flushBody.current?.() ?? null) : null;
    return content === null || content === v.content ? v : { ...v, content };
  }

  function openTab(next: Tab) {
    flushBody.current?.();
    setTab(next);
  }

  /** A slug nobody has touched follows the title, or the film when the title has no Latin letters. */
  function autoSlug(title: string, film: PickerMovie | undefined): string {
    return slugify(title) || (film && title.trim() ? slugify(`${film.title} review`) : "");
  }

  const autoSlugBase = useRef(slugify(initial?.title ?? ""));
  function follow(title: string, film: PickerMovie | undefined) {
    const slug = autoSlug(title, film);
    autoSlugBase.current = slug;
    setV((prev) => ({ ...prev, slug }));
  }

  const [uploadsInFlight, setUploadsInFlight] = useState(0);

  /**
   * Upload one file; resolve to its URL and alt text, or null after putting
   * the reason in the error slot. Shared by both writing surfaces — the
   * visual editor inserts the image node itself, the markdown textarea wraps
   * this in its placeholder-token flow below.
   */
  const uploadOne = useCallback(async (file: File): Promise<UploadedImage | null> => {
    if (!file.type.startsWith("image/")) return null;
    if (file.size > 20 * 1024 * 1024) {
      setError(`"${file.name}" is larger than 20 MB.`);
      return null;
    }

    // Alt text starts as the filename — the one hint the author has already
    // typed. Brackets and newlines would break the markdown around it.
    const alt =
      file.name
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/[[\]\n\r]/g, " ")
        .trim() || "image";

    setUploadsInFlight((n) => n + 1);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/v1/my/review-images", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error ?? `Uploading "${file.name}" failed — try again.`);
        return null;
      }
      return { url: data.url, alt };
    } catch {
      setError("Network error during upload — your text is untouched, try again.");
      return null;
    } finally {
      setUploadsInFlight((n) => n - 1);
    }
  }, []);

  /* ── Autosave: this browser first (instant, offline-proof) ── */
  function storeLocally(draft: ReviewDraft) {
    try {
      window.localStorage.setItem(
        storeKey,
        JSON.stringify({
          at: new Date().toISOString(),
          draft,
          rated,
          id: draftId.current,
        } satisfies StoredDraft),
      );
      setSavedAt(new Date().toLocaleTimeString("en-US", { timeStyle: "short" }));
    } catch {
      /* storage full or blocked — saving is best-effort */
    }
  }

  function clearLocal() {
    try {
      window.localStorage.removeItem(storeKey);
    } catch {
      /* storage blocked — nothing to clean up */
    }
  }

  // The effects and listeners below outlive a render; they call through this.
  const latest = useRef({ current, storeLocally, pushDraft });
  useEffect(() => {
    latest.current = { current, storeLocally, pushDraft };
  });

  useEffect(() => {
    if (!dirty.current) return;
    const t = window.setTimeout(() => latest.current.storeLocally(latest.current.current()), 900);
    return () => window.clearTimeout(t);
  }, [v, rated, storeKey]);

  // A phone does not close a page, it stops it: switching apps may be the last
  // event this tab ever gets, and `beforeunload` does not fire for it.
  useEffect(() => {
    function onHide() {
      if (document.visibilityState === "hidden" && dirty.current) {
        latest.current.storeLocally(latest.current.current());
      }
    }
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  // Following a link inside the site fires neither of the browser's leaving events.
  useEffect(
    () => () => {
      if (dirty.current) latest.current.storeLocally(latest.current.current());
    },
    [],
  );

  // Safari before 26 and Firefox ignore `field-sizing`, and a long title would
  // scroll out of its one line there.
  useEffect(() => {
    const el = document.getElementById("rv-title");
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [v.title]);

  /* ── Autosave: then the server, so the draft survives this device ── */
  const pushing = useRef(false);
  async function pushDraft(): Promise<boolean> {
    // One at a time: two first saves in flight would each create a draft.
    if (pushing.current) return false;
    pushing.current = true;
    const d = current();
    const at = version.current;
    setServerState("saving");
    try {
      const res = await fetch("/api/v1/my/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...d, id: draftId.current ?? undefined }),
      });
      if (!res.ok) {
        // The row was deleted elsewhere: the next save starts a new one.
        if (res.status === 404 && !reviewId) draftId.current = null;
        setServerState("local");
        return false;
      }
      const data = (await res.json()) as { id: string };
      draftId.current = data.id;
      setSavedAt(new Date().toLocaleTimeString("en-US", { timeStyle: "short" }));
      setServerState("saved");
      if (version.current === at) {
        // The account has everything, so there is nothing to warn about on the
        // way out and nothing for this browser to offer back next time.
        dirty.current = false;
        setIsDirty(false);
        clearLocal();
      }
      return true;
    } catch {
      setServerState("local"); // offline: the browser copy is authoritative
      return false;
    } finally {
      pushing.current = false;
    }
  }

  useEffect(() => {
    if (!dirty.current || !serverDrafts || busy) return;
    // Nothing to attach a draft to until a film is chosen, and no point storing
    // an untouched shell.
    if (!v.movieId || (!v.content.trim() && !v.title.trim())) return;
    const t = window.setTimeout(() => void latest.current.pushDraft(), 4000);
    return () => window.clearTimeout(t);
  }, [v, serverDrafts, busy]);

  /* ── Is this slug still free? ──
   *
   * Only the "is it taken" half needs the server, and only that half is state.
   * Empty, malformed and unchanged-from-saved are all decidable from the text in
   * hand, so they are derived during render — putting them in state would mean
   * setting state in this effect's body on every keystroke, re-rendering during
   * commit and re-running the effect.
   *
   * The answer is stored with the slug it answered *for*, so a reply that arrives
   * after the field moved on is ignored instead of mislabelling the new value.
   */
  useEffect(() => {
    const candidate = v.slug.trim();
    if (localSlug !== "ok") return;
    if (initial?.slug && candidate === initial.slug) return;

    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      setRemoteSlug({ slug: candidate, state: "checking" });
      try {
        const params = new URLSearchParams({ slug: candidate });
        const own = reviewId ?? draftId.current;
        if (own) params.set("exclude", own);
        const res = await fetch(`/api/v1/my/slug-check?${params}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setRemoteSlug({ slug: candidate, state: "unknown" });
          return;
        }
        const data = (await res.json()) as { available: boolean; reason: string };
        if (!data.available && data.reason !== "invalid" && !slugTouched) {
          // Nobody chose this address, so nobody should have to fix it.
          const base = autoSlugBase.current;
          const n = candidate === base ? 2 : Number(candidate.slice(base.length + 1)) + 1;
          setV((prev) => (prev.slug === candidate ? { ...prev, slug: `${base}-${n || 2}` } : prev));
          return;
        }
        setRemoteSlug({
          slug: candidate,
          state: data.available ? "free" : data.reason === "invalid" ? "invalid" : "taken",
        });
      } catch {
        // aborted or offline: publishing still checks server-side
        setRemoteSlug({ slug: candidate, state: "unknown" });
      }
    }, 500);

    return () => {
      controller.abort();
      window.clearTimeout(t);
    };
  }, [v.slug, localSlug, reviewId, initial?.slug, slugTouched]);

  /* ── Guard against losing work ── */
  useEffect(() => {
    function onLeave(e: BeforeUnloadEvent) {
      if (dirty.current) e.preventDefault();
    }
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  /* ── Saving ── */

  // Ctrl+S and the button share one path, so "saved" always means the same thing.
  async function saveDraftNow() {
    if (!serverDrafts) {
      // No drafts channel here — a published review, or an admin editing
      // someone else's. It goes through the validated API in place.
      await saveInPlace();
      return;
    }
    const d = current();
    storeLocally(d);
    if (!d.movieId) {
      setError("Kept in this browser. Pick a film and it saves to your account too.");
      return;
    }
    setError(null);
    await pushDraft();
  }

  /**
   * Save through the validated API without leaving the page.
   *
   * The API wants the full, valid review (it is the same endpoint the Save
   * button uses), so this checks completeness first and surfaces the problem
   * instead of a bare 400.
   */
  async function saveInPlace() {
    const target = reviewId ?? draftId.current;
    if (!target || busy) return;
    const d = current();
    const at = version.current;
    const problem = firstProblem(d);
    if (problem) {
      fail(problem);
      return;
    }

    setError(null);
    setServerState("saving");
    try {
      const res = await fetch(`${apiBase}/${target}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...d,
          excerpt: d.excerpt || undefined,
          verdict: d.verdict || undefined,
          rating: Number(d.rating),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setServerState("local");
        setError(data.error ?? "Save failed — your text is still in this browser.");
        return;
      }
      if (version.current === at) {
        dirty.current = false;
        setIsDirty(false);
        clearLocal();
      }
      setSavedAt(new Date().toLocaleTimeString("en-US", { timeStyle: "short" }));
      setServerState("saved");
    } catch {
      setServerState("local");
      setError("Network error — your text is saved in this browser, try again.");
    }
  }

  /** What is missing before this can be published, in the order to fix it. */
  function firstProblem(d: ReviewDraft): { field: Field; text: string } | null {
    if (!d.movieId) return { field: "film", text: "Pick the film this review is about." };
    if (!rated) return { field: "score", text: "Give the film a score." };
    if (!d.title.trim()) return { field: "title", text: "Give the review a title." };
    if (!d.content.trim()) return { field: "body", text: "The review has no text yet." };
    if (asksAbout && !about.trim()) {
      return { field: "about", text: "Add one line about yourself. It appears under your review." };
    }
    if (!d.slug.trim()) return { field: "slug", text: "The web address is empty." };
    if (slugState === "invalid") {
      return {
        field: "slug",
        text: "The web address may only contain lowercase letters, numbers and hyphens.",
      };
    }
    if (slugState === "taken") {
      return { field: "slug", text: "That web address is already in use. Choose another." };
    }
    return null;
  }

  /** Take the author to the thing that is missing, not just name it. */
  function jumpTo(field: Field) {
    if (field === "slug") setDetailsOpen(true);
    if (field === "body") openTab("write");
    // After the tab or the panel has had a render to appear in.
    window.setTimeout(() => {
      const el =
        field === "body"
          ? document.querySelector<HTMLElement>(".cx-writing .cx-richtext")
          : document.getElementById(`rv-${field}`);
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
    }, 50);
  }

  function fail(problem: { field: Field; text: string }) {
    setError(problem.text);
    jumpTo(problem.field);
  }

  /**
   * The single save path.
   *
   * The intent is an argument, not state. It used to be set by an `onClick` on
   * each submit button — `set("status", "PUBLISHED")` — and read back inside the
   * submit handler. Both handlers run in the same event, before React re-renders,
   * so the submit read the *previous* status: pressing "Publish review" on a new
   * review sent `status: "DRAFT"` and silently filed it as a draft. Passing the
   * intent in removes the race rather than papering over it.
   */
  async function save(intent: "DRAFT" | "PUBLISHED") {
    if (busy) return;
    setError(null);

    const d = current();
    if (intent === "PUBLISHED") {
      const problem = firstProblem(d);
      if (problem) {
        fail(problem);
        return;
      }
    } else if (!d.movieId || !d.title.trim()) {
      setError("A draft needs at least a film and a title.");
      return;
    }

    setBusy(true);
    try {
      if (intent === "PUBLISHED" && asksAbout) {
        const res = await fetch("/api/v1/my/profile", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: byline.displayName ?? undefined, bio: about.trim() }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setError(data.error ?? "Your line about yourself could not be saved. Try again.");
          return;
        }
        setHasBio(true);
      }
      const payload = {
        ...d,
        status: intent,
        excerpt: d.excerpt || undefined,
        verdict: d.verdict || undefined,
        rating: Number(d.rating),
      };
      // If autosave already created a server draft, publishing updates that row
      // rather than creating a second review.
      const target = reviewId ?? draftId.current;
      const res = await fetch(target ? `${apiBase}/${target}` : apiBase, {
        method: target ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}) as Record<string, unknown>);
      if (!res.ok) {
        const detail = (data as { details?: { path?: string; message?: string }[] }).details?.[0];
        setError(
          detail
            ? `${detail.path}: ${detail.message}`
            : ((data as { error?: string }).error ?? "Save failed"),
        );
        return;
      }
      // Only now is the local copy redundant.
      dirty.current = false;
      setIsDirty(false);
      setV((prev) => ({ ...prev, status: intent }));
      clearLocal();
      // A first publication ends on the thing itself. Elsewhere, back to the list.
      router.push(intent === "PUBLISHED" && !published && draftSync ? `/reviews/${d.slug}` : doneHref);
      router.refresh();
    } catch {
      setError("Network error — your draft is saved in this browser, try again.");
    } finally {
      setBusy(false);
    }
  }

  /* ── Derived ── */

  // Preview with the chosen film's real media, so :::trailer and :::still show
  // what the published page will show rather than a placeholder.
  //
  // Looked up in `knownMovies`, not in `movies`: the picker now finds films on
  // the server, so a film chosen from search results was never in the seed list.
  // Before this the preview silently fell back to "This film" with no trailer and
  // no stills for anything the page had not been handed up front.
  const chosen = knownMovies.get(v.movieId);
  const trailerKey = chosen?.trailerKey ?? null;
  const stills = chosen?.stills;
  const media = useMemo<ReviewMedia>(
    () => ({ title: chosen?.title ?? "This film", trailerKey, stills: stills ?? [] }),
    [chosen?.title, trailerKey, stills],
  );
  // One pass over the text per change to it, not per keystroke in another field.
  const { words, minutes, counted } = useMemo(
    () => ({
      words: countWords(v.content),
      minutes: readingMinutes(v.content),
      counted: reviewWordCount(v.content),
    }),
    [v.content],
  );

  const published = v.status === "PUBLISHED";
  const saveLabel =
    uploadsInFlight > 0
      ? `Uploading ${uploadsInFlight} image${uploadsInFlight > 1 ? "s" : ""}…`
      : serverState === "saving"
        ? "Saving…"
        : !savedAt
          ? isDirty
            ? "Not saved yet"
            : null
          : serverState === "saved"
            ? `Saved to your account ${savedAt}`
            : !v.movieId
              ? `Saved in this browser ${savedAt}. Pick a film to sync`
              : `Saved in this browser ${savedAt}`;

  const steps: { field: Field; label: string; done: boolean }[] = [
    { field: "film", label: "Film", done: Boolean(v.movieId) },
    { field: "score", label: "Score", done: rated },
    { field: "title", label: "Title", done: Boolean(v.title.trim()) },
    { field: "body", label: "Review", done: Boolean(v.content.trim()) },
    ...(asksAbout
      ? [{ field: "about" as const, label: "About you", done: Boolean(about.trim()) }]
      : []),
  ];
  const titleNote = titleAdvice(v.title, chosen?.title);
  const next = steps.find((s) => !s.done);
  const publishLabel = busy ? "Saving…" : published ? "Save changes" : "Publish";

  const slugNote =
    slugState === "taken"
      ? { tone: "text-red-400", text: "Already in use. Choose another." }
      : slugState === "invalid"
        ? { tone: "text-red-400", text: "Lowercase letters, numbers and hyphens only." }
        : slugState === "checking"
          ? { tone: "text-muted", text: "Checking…" }
          : slugState === "free"
            ? { tone: "text-positive", text: "Available." }
            : null;

  const emptyPreview = <p className="text-sm text-muted">Nothing to preview yet.</p>;

  return (
    // Not a submit-driven form: the two save buttons mean different things and
    // the intent is passed explicitly.
    <form
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // Both writing surfaces handle this themselves; here it covers the rest.
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && !e.defaultPrevented) {
          e.preventDefault();
          void saveDraftNow();
        }
      }}
      className="cx-writing"
    >
      {offerRestore && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-accent-dim bg-accent/10 px-4 py-2 text-sm">
          <span className="py-1">
            This browser kept unsaved work
            {stored?.at ? ` from ${new Date(stored.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : ""}
            .
          </span>
          <span className="flex gap-4">
            <button
              type="button"
              onClick={() => {
                setV(stored!.draft);
                setRated(stored!.rated ?? stored!.draft.rating !== EMPTY.rating);
                if (!reviewId && stored!.id) draftId.current = stored!.id;
                setSlugTouched(
                  Boolean(stored!.draft.slug) &&
                    stored!.draft.slug !== slugify(stored!.draft.title),
                );
                autoSlugBase.current = slugify(stored!.draft.title);
                setRestoreHandled(true);
                markDirty();
              }}
              className="py-2 font-semibold text-accent underline underline-offset-2"
            >
              Restore
            </button>
            <button
              type="button"
              onClick={() => {
                clearLocal();
                setRestoreHandled(true);
              }}
              className="py-2 text-muted underline underline-offset-2 hover:text-foreground"
            >
              Discard
            </button>
          </span>
        </div>
      )}

      <div
        className={`grid gap-5 lg:items-start ${
          tab === "split" ? "" : "lg:grid-cols-[minmax(0,1fr)_18rem]"
        }`}
      >
        <div className="min-w-0 space-y-4">
          {/* ── The film and the score ── */}
          <section aria-label="Film and score" className={`${panel} flex gap-4`}>
            <FilmThumb
              poster={chosen?.poster}
              className="hidden h-[126px] w-[84px] min-[400px]:block"
            />
            <div className="min-w-0 flex-1 space-y-3">
              <MoviePicker
                inputId="rv-film"
                initial={movies}
                value={v.movieId}
                selected={chosen ?? null}
                onChange={(m) => {
                  // The editor is rebuilt around the new film's trailer and stills.
                  flushBody.current?.();
                  setKnownMovies((prev) => new Map(prev).set(m.id, m));
                  set("movieId", m.id);
                  if (!slugTouched) follow(v.title, m);
                }}
              />
              <StarPicker
                id="rv-score"
                value={v.rating}
                rated={rated}
                onChange={(r) => {
                  setRated(true);
                  set("rating", r);
                }}
              />
            </div>
          </section>

          {/* ── The review itself ── */}
          <section aria-label="Your review">
            <textarea
              id="rv-title"
              rows={1}
              maxLength={200}
              value={v.title}
              aria-label="Title"
              enterKeyHint="next"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault(); // a title is one line; Enter starts the review
                jumpTo("body");
              }}
              onChange={(e) => {
                const title = e.target.value.replace(/\n+/g, " ");
                set("title", title);
                if (!slugTouched) follow(title, chosen);
              }}
              placeholder="Title"
              className="field-sizing-content block w-full resize-none bg-transparent px-1 py-2 text-2xl font-bold leading-tight tracking-tight outline-none placeholder:text-muted/60 sm:text-3xl"
            />

            {titleNote && <p className="px-1 pb-1 text-xs text-muted">{titleNote}</p>}

            <details className="mt-1 rounded-lg border border-line px-3 text-sm">
              <summary className="cursor-pointer py-2.5 text-muted hover:text-foreground">
                Not sure what to write? Answer these three
              </summary>
              <ol className="space-y-2.5 border-t border-line py-3">
                {REVIEW_QUESTIONS.map((q) => (
                  <li key={q.ask}>
                    <span className="font-semibold">{q.ask}</span>
                    <span className="block text-muted">{q.why}</span>
                  </li>
                ))}
              </ol>
            </details>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div
                role="group"
                aria-label="View"
                className="flex gap-1 rounded-lg border border-line p-0.5"
              >
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTab(t.id)}
                    title={t.hint}
                    aria-pressed={tab === t.id}
                    // Split needs the width for two columns.
                    className={`min-h-9 rounded px-3 text-xs font-semibold transition-colors sm:min-h-7 ${
                      tab === t.id ? "bg-accent text-black" : "text-muted hover:text-foreground"
                    } ${t.id === "split" ? "hidden lg:block" : ""}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="ml-auto text-xs tabular-nums text-muted">
                {words === 0 ? "" : `${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"} · ${minutes} min read`}
              </span>
            </div>

            <div className="mt-3">
              {tab === "write" && (
                <RichEditor
                  value={v.content}
                  onChange={setContent}
                  onTouched={markDirty}
                  flushRef={flushBody}
                  onSaveShortcut={() => void saveDraftNow()}
                  uploadImage={uploadOne}
                  media={media}
                />
              )}
              {(tab === "markdown" || tab === "split") && (
                <MarkdownEditor
                  value={v.content}
                  onChange={editSource}
                  onSaveShortcut={() => void saveDraftNow()}
                  onPreview={() => openTab("preview")}
                  uploadImage={uploadOne}
                  media={media}
                  filmChosen={Boolean(chosen)}
                  split={tab === "split"}
                />
              )}
              {tab === "preview" && (
                <div className="min-h-[50dvh] rounded-lg border border-line bg-background p-4 sm:p-6">
                  <p className="text-sm text-muted">
                    {chosen ? `${chosen.title}${chosen.year ? ` (${chosen.year})` : ""}` : "No film yet"}
                    {rated && (
                      <span className="text-accent"> · {(v.rating / 2).toFixed(1)} of 5 stars</span>
                    )}
                  </p>
                  <h2 className="mt-1 text-balance text-2xl font-bold tracking-tight sm:text-3xl">
                    {v.title.trim() || "Untitled"}
                  </h2>
                  {v.verdict.trim() && (
                    <p className="mt-3 border-l-2 border-accent pl-3 text-lg font-semibold leading-snug">
                      {v.verdict}
                    </p>
                  )}
                  <div className="mt-6">
                    {v.content.trim() ? <ReviewBody content={v.content} media={media} /> : emptyPreview}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ── Everything around the review ── */}
        <aside
          aria-label="Publishing"
          className={`space-y-4 ${
            tab === "split"
              ? ""
              : "lg:sticky lg:top-[calc(var(--cx-top,0px)+1rem)] lg:max-h-[calc(100dvh-var(--cx-top,0px)-2rem)] lg:overflow-y-auto"
          }`}
        >
          <div className={`${panel} space-y-4`}>
            <label className="block text-sm">
              <span className="font-semibold">Your verdict in one line</span>
              <textarea
                rows={3}
                maxLength={300}
                value={v.verdict}
                onChange={(e) => set("verdict", e.target.value.replace(/\n+/g, " "))}
                placeholder="Bong draws class with architecture instead of dialogue."
                className={`${input} resize-none`}
              />
              <span className="mt-1 block text-xs text-muted">
                Optional. Shown large beside your score and in search results.
              </span>
            </label>

            <fieldset>
              <legend className="text-sm font-semibold">Spoilers</legend>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-line p-0.5">
                {SPOILERS.map((s) => (
                  <label
                    key={s.id}
                    className="grid min-h-10 cursor-pointer place-items-center rounded text-sm text-muted transition-colors hover:text-foreground has-checked:bg-surface-raised has-checked:font-semibold has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-accent sm:min-h-8"
                  >
                    <input
                      type="radio"
                      name="spoilers"
                      value={s.id}
                      checked={v.spoilers === s.id}
                      onChange={() => set("spoilers", s.id)}
                      className="sr-only"
                    />
                    {s.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <details
              open={detailsOpen}
              onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
              className="border-t border-line pt-3 text-sm"
            >
              <summary className="cursor-pointer py-1 text-muted hover:text-foreground">
                Teaser and web address
              </summary>
              <label className="mt-2 block">
                <span className="text-muted">Teaser on cards and listings</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={v.excerpt}
                  onChange={(e) => set("excerpt", e.target.value)}
                  className={input}
                />
              </label>
              <label className="mt-3 block">
                <span className="text-muted">Web address</span>
                <input
                  id="rv-slug"
                  maxLength={120}
                  value={v.slug}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setSlugTouched(true);
                    set("slug", e.target.value);
                  }}
                  aria-invalid={slugState === "taken" || slugState === "invalid"}
                  className={`${input} font-mono ${
                    slugState === "taken" || slugState === "invalid" ? "border-red-400/60" : ""
                  }`}
                />
                <span className={`mt-1 block min-h-4 text-xs ${slugNote?.tone ?? "text-muted"}`}>
                  {slugNote?.text ?? ""}
                </span>
              </label>
            </details>
          </div>

          {asksAbout && (
            <label className={`${panel} block text-sm`}>
              <span className="font-semibold">One line about you</span>
              <textarea
                id="rv-about"
                rows={2}
                maxLength={600}
                value={about}
                onChange={(e) => {
                  setAbout(e.target.value);
                  setError(null);
                }}
                placeholder="I watch horror on weekends and cry at musicals."
                className={`${input} resize-none`}
              />
              <span className="mt-1 block text-xs text-muted">
                Shown under your reviews as {byline.displayName ?? "your byline"}. You only do this once.
              </span>
            </label>
          )}

          <div className={`${panel} space-y-3`}>
            <ol className="flex flex-wrap gap-x-4 gap-y-1 lg:grid lg:grid-cols-2">
              {steps.map((s) => (
                <li key={s.field}>
                  <button
                    type="button"
                    onClick={() => jumpTo(s.field)}
                    className={`flex min-h-9 items-center gap-2 text-sm lg:min-h-7 ${
                      s.done ? "text-muted" : "font-semibold text-foreground"
                    } hover:text-accent`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-4 w-4 place-items-center rounded-full border text-[10px] leading-none ${
                        s.done ? "border-positive bg-positive text-black" : "border-muted"
                      }`}
                    >
                      {s.done ? "✓" : ""}
                    </span>
                    {s.label}
                    <span className="sr-only">{s.done ? " done" : " still to do"}</span>
                  </button>
                </li>
              ))}
            </ol>
            {counted > 0 && counted < MIN_REVIEW_WORDS && (
              <div className="text-xs text-muted">
                <span aria-hidden="true" className="mb-1.5 block h-1 rounded-full bg-line">
                  <i
                    className="block h-1 rounded-full bg-accent"
                    style={{ width: `${(counted / MIN_REVIEW_WORDS) * 100}%` }}
                  />
                </span>
                {MIN_REVIEW_WORDS - counted} more {MIN_REVIEW_WORDS - counted === 1 ? "word" : "words"}{" "}
                and it can appear on the front page and in search.
              </div>
            )}
            {error && (
              <p role="alert" className="hidden text-sm text-red-400 lg:block">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={busy || blocked}
              onClick={() => void save("PUBLISHED")}
              className="hidden w-full rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-black hover:opacity-90 disabled:opacity-50 lg:block"
            >
              {publishLabel}
            </button>
            {blocked && (
              <Link href="/me/settings" className="block text-sm text-accent hover:opacity-80">
                Add your writer biography before publishing →
              </Link>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void (published ? save("DRAFT") : saveDraftNow())}
                className="min-h-11 flex-1 rounded-lg border border-line px-3 text-sm font-semibold hover:border-accent-dim disabled:opacity-50 lg:min-h-9"
              >
                {published ? "Unpublish to draft" : "Save draft"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dirty.current) storeLocally(current());
                  dirty.current = false;
                  setIsDirty(false);
                  router.push(doneHref);
                }}
                className="min-h-11 rounded-lg px-3 text-sm text-muted hover:text-foreground lg:min-h-9"
              >
                Leave
              </button>
            </div>
            <p className="hidden min-h-4 text-xs text-muted lg:block" aria-live="polite">
              {saveLabel}
            </p>
          </div>
        </aside>
      </div>

      {/* ── Phones and tablets: what is left, and Publish, always in reach ── */}
      <div className="cx-write-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-background/95 px-4 pt-2 backdrop-blur lg:hidden">
        {error && (
          <p role="alert" className="pb-2 text-sm text-red-400">
            {error}
          </p>
        )}
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <div className="min-w-0 flex-1">
            {next ? (
              <button
                type="button"
                onClick={() => jumpTo(next.field)}
                className="flex min-h-11 w-full flex-col items-start justify-center text-left"
              >
                <span className="flex gap-1" aria-hidden="true">
                  {steps.map((s) => (
                    <i
                      key={s.field}
                      className={`block h-1 w-6 rounded-full ${s.done ? "bg-positive" : "bg-line"}`}
                    />
                  ))}
                </span>
                <span className="mt-1.5 truncate text-sm">
                  Next: <span className="font-semibold">{next.label}</span>
                </span>
              </button>
            ) : (
              <span className="block text-sm font-semibold">
                {published ? "Published" : "Ready to publish"}
              </span>
            )}
            {saveLabel && (
              <span className="block truncate text-xs text-muted" aria-live="polite">
                {saveLabel}
              </span>
            )}
          </div>
          {!blocked ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save("PUBLISHED")}
              className="min-h-11 shrink-0 rounded-lg bg-accent px-5 text-sm font-semibold text-black disabled:opacity-50"
            >
              {publishLabel}
            </button>
          ) : (
            // A greyed-out button would not say why, and the reason is far below.
            <Link
              href="/me/settings"
              className="grid min-h-11 shrink-0 place-items-center rounded-lg border border-accent px-4 text-sm font-semibold text-accent"
            >
              Add a bio to publish
            </Link>
          )}
        </div>
      </div>
    </form>
  );
}
