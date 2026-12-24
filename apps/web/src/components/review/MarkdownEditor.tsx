"use client";

// The review as markdown source, with an optional live preview beside it.
// Split out of ReviewEditor so its code loads only when somebody opens it:
// most reviews are written in the visual editor and never need any of this.
import { useCallback, useRef } from "react";
import type { UploadedImage } from "./editor/RichEditor";
import { EditorToolbar, Glyphs, type ToolAction } from "./EditorToolbar";
import { ReviewBody, type ReviewMedia } from "./ReviewBody";

/**
 * Shortcut hints are rendered on the server too, so they cannot depend on
 * `navigator` — a Mac reading "⌘" after the server wrote "Ctrl" is a hydration
 * mismatch. Naming both keys is honest on either platform.
 */
const MOD = "⌘/Ctrl";

export function MarkdownEditor({
  value,
  onChange,
  onSaveShortcut,
  onPreview,
  uploadImage: uploadOne,
  media,
  filmChosen: chosen,
  split,
}: {
  value: string;
  /** Must be stable: every editing helper here is memoised on it. */
  onChange: (markdown: string) => void;
  onSaveShortcut: () => void;
  onPreview: () => void;
  uploadImage: (file: File) => Promise<UploadedImage | null>;
  media: ReviewMedia;
  filmChosen: boolean;
  split: boolean;
}) {
  const area = useRef<HTMLTextAreaElement>(null);

  /* ── Undo-safe text editing ──
   *
   * Every insertion goes through `execCommand`, not through React state.
   *
   * Writing the whole textarea value back through `setState` — which is what the
   * toolbar and the list handler used to do — replaces the DOM value wholesale
   * and wipes the browser's native undo history. The effect is that Cmd+Z after
   * bolding a word does nothing, or jumps somewhere unrelated. In an editor
   * meant for pieces thousands of words long, that is data loss.
   *
   * `execCommand` is deprecated and still the only API that inserts into a
   * textarea through the browser's own editing pipeline, so undo, redo and the
   * input event all behave. It dispatches `input`, so React's onChange keeps
   * state in sync for free. The state fallback below runs only where it is
   * unavailable — the edit still lands, only undo suffers.
   */
  const applyEdit = useCallback(
    (start: number, end: number, text: string, select?: { start: number; end: number }) => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);

      let ok = false;
      try {
        ok = text
          ? document.execCommand("insertText", false, text)
          : document.execCommand("delete");
      } catch {
        ok = false;
      }

      if (!ok) {
        const next = el.value.slice(0, start) + text + el.value.slice(end);
        onChange(next);
      }

      const caret = select ?? { start: start + text.length, end: start + text.length };
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(caret.start, caret.end);
      });
    },
    [onChange],
  );

  /** Wrap the selection (or a placeholder) in a pair of markers. */
  const wrap = useCallback(
    (before: string, after = before, placeholder = "") => {
      const el = area.current;
      if (!el) return;
      const { selectionStart: s, selectionEnd: e, value } = el;
      const picked = value.slice(s, e) || placeholder;

      // Already wrapped? Unwrap instead, so the button toggles rather than
      // stacking ****bold**** on a second press. Two shapes count as wrapped:
      // the markers just outside the selection (`**|bold|**`), and the markers
      // inside it (`|**bold**|`, what a double-click-drag or Ctrl+A selects).
      const outerStart = s - before.length;
      const outerEnd = e + after.length;
      if (
        outerStart >= 0 &&
        value.slice(outerStart, s) === before &&
        value.slice(e, outerEnd) === after
      ) {
        const inner = value.slice(s, e);
        applyEdit(outerStart, outerEnd, inner, {
          start: outerStart,
          end: outerStart + inner.length,
        });
        return;
      }
      if (
        e - s >= before.length + after.length &&
        value.slice(s, e).startsWith(before) &&
        value.slice(s, e).endsWith(after)
      ) {
        const inner = value.slice(s + before.length, e - after.length);
        applyEdit(s, e, inner, { start: s, end: s + inner.length });
        return;
      }

      applyEdit(s, e, before + picked + after, {
        start: s + before.length,
        end: s + before.length + picked.length,
      });
    },
    [applyEdit],
  );

  /** Insert a block at the caret, on its own line. */
  const block = useCallback(
    (snippet: string) => {
      const el = area.current;
      if (!el) return;
      const { selectionStart: s, value } = el;
      const atLineStart = s === 0 || value[s - 1] === "\n";
      const text = (atLineStart ? "" : "\n") + snippet;
      applyEdit(s, s, text);
    },
    [applyEdit],
  );

  /* ── Image upload ──
   *
   * The flow is placeholder-first: a token goes in at the caret immediately, the
   * upload runs, and the token is then replaced with the real `![alt](url)` —
   * or removed, on failure. Inserting at the *caret's position on completion*
   * instead would land the image mid-sentence for anyone who kept typing while
   * a large file uploaded, which is exactly when it matters.
   */
  const uploadSeq = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Replace a placeholder token wherever the author has since moved it. */
  const replaceToken = useCallback(
    (token: string, replacement: string) => {
      const el = area.current;
      if (!el) return;
      const idx = el.value.indexOf(token);
      if (idx === -1) {
        // The author deleted the placeholder mid-upload: that reads as "never
        // mind", so a success is dropped rather than re-inserted somewhere
        // surprising.
        return;
      }
      applyEdit(idx, idx + token.length, replacement);
    },
    [applyEdit],
  );

  const uploadImages = useCallback(
    async (files: Iterable<File>) => {
      for (const file of files) {
        if (!file.type.startsWith("image/")) continue;
        const token = `![Uploading ${file.name}…](upload-${++uploadSeq.current})`;
        block(`${token}\n\n`);
        const uploaded = await uploadOne(file);
        if (uploaded) replaceToken(token, `![${uploaded.alt}](${uploaded.url})`);
        else replaceToken(token, "");
      }
    },
    [block, replaceToken, uploadOne],
  );
  /* ── Keyboard ── */

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const mod = e.metaKey || e.ctrlKey;

    if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      onPreview();
      return;
    }

    if (mod && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      const shortcuts: Record<string, () => void> = {
        b: () => wrap("**", "**", "bold"),
        i: () => wrap("*", "*", "italic"),
        k: () => wrap("[", "](https://)", "link text"),
        e: () => wrap("`", "`", "code"),
      };
      if (shortcuts[k]) {
        e.preventDefault();
        shortcuts[k]();
        return;
      }
      if (k === "s") {
        // The browser's Save Page is never what someone writing a review wants.
        e.preventDefault();
        onSaveShortcut();
        return;
      }
    }

    // ── Tab: indent list items, but never steal Tab from keyboard navigation.
    // Tab only indents where indenting is plausibly meant — inside a list item,
    // or across a multi-line selection. Everywhere else it moves focus, which is
    // the behaviour someone tabbing through the form depends on.
    if (e.key === "Tab" && !mod && !e.altKey) {
      const { selectionStart: s, selectionEnd: t, value } = el;
      const lineStart = value.lastIndexOf("\n", s - 1) + 1;
      const lineEnd = value.indexOf("\n", lineStart) === -1 ? value.length : value.indexOf("\n", lineStart);
      const inList = /^\s*([-*+]|\d+\.)\s/.test(value.slice(lineStart, lineEnd));
      const multiline = value.slice(s, t).includes("\n");

      if (!inList && !multiline) return; // let focus move

      e.preventDefault();
      const blockStart = lineStart;
      const nlAfter = value.indexOf("\n", t);
      const blockEnd = nlAfter === -1 ? value.length : nlAfter;
      const lines = value.slice(blockStart, blockEnd).split("\n");
      const shifted = e.shiftKey
        ? lines.map((l) => l.replace(/^ {1,2}/, ""))
        : lines.map((l) => `  ${l}`);
      const next = shifted.join("\n");
      applyEdit(blockStart, blockEnd, next, {
        start: blockStart,
        end: blockStart + next.length,
      });
      return;
    }

    // ── Enter: continue the structure the caret is inside.
    if (e.key === "Enter" && !e.shiftKey && !mod) {
      const upto = el.value.slice(0, el.selectionStart);
      const line = upto.slice(upto.lastIndexOf("\n") + 1);

      // A checkbox is a list item with a box, so it has to be tested first.
      const task = /^(\s*)([-*+])\s+\[[ xX]\]\s+(.*)$/.exec(line);
      const listItem = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(line);
      const quote = /^(\s*)>\s?(.*)$/.exec(line);
      const m = task ?? listItem ?? quote;
      if (!m) return;

      e.preventDefault();
      const at = el.selectionStart;

      const rest = task ? m[3] : listItem ? m[3] : m[2];
      if (rest.trim() === "") {
        // Empty item: end the structure rather than making another one.
        applyEdit(at - line.length, at, "");
        return;
      }

      let insert: string;
      if (task) {
        insert = `\n${m[1]}${m[2]} [ ] `;
      } else if (listItem) {
        const marker = m[2];
        insert = `\n${m[1]}${
          /^\d+\.$/.test(marker) ? `${Number.parseInt(marker, 10) + 1}.` : marker
        } `;
      } else {
        insert = `\n${m[1]}> `;
      }
      applyEdit(at, at, insert);
    }
  }

  /**
   * Pasting a URL over selected text makes a link out of it.
   *
   * This is the one paste anyone does deliberately in a review — dropping a
   * source onto the phrase it supports — and without it the paste destroys the
   * phrase and has to be undone and redone by hand.
   */
  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;

    // A pasted image (screenshot, copied picture) uploads directly. Checked
    // before the URL branch: when both are on the clipboard, the file is the
    // deliberate payload.
    const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (images.length > 0) {
      e.preventDefault();
      void uploadImages(images);
      return;
    }

    const { selectionStart: s, selectionEnd: t } = el;
    if (s === t) return; // nothing selected — a normal paste

    const pasted = e.clipboardData.getData("text/plain").trim();
    if (!/^https?:\/\/\S+$/i.test(pasted) || /\s/.test(pasted)) return;

    e.preventDefault();
    const picked = el.value.slice(s, t);
    const link = `[${picked}](${pasted})`;
    applyEdit(s, t, link, { start: s + 1, end: s + 1 + picked.length });
  }

  /** Dropping image files onto the text uploads them where they landed. */
  function onDrop(e: React.DragEvent<HTMLTextAreaElement>) {
    const images = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return; // dropped text — the browser handles it
    e.preventDefault();
    void uploadImages(images);
  }

  const toolGroups: ToolAction[][] = [
    [
      {
        id: "bold",
        label: "Bold",
        hint: `${MOD}+B`,
        glyph: Glyphs.bold,
        run: () => wrap("**", "**", "bold"),
      },
      {
        id: "italic",
        label: "Italic",
        hint: `${MOD}+I`,
        glyph: Glyphs.italic,
        run: () => wrap("*", "*", "italic"),
      },
      {
        id: "strike",
        label: "Strikethrough",
        hint: "~~text~~",
        glyph: Glyphs.strike,
        run: () => wrap("~~", "~~", "struck"),
      },
      {
        id: "highlight",
        label: "Highlight",
        hint: "==text==",
        glyph: Glyphs.highlight,
        run: () => wrap("==", "==", "highlight"),
      },
      {
        id: "code",
        label: "Inline code",
        hint: `${MOD}+E`,
        glyph: Glyphs.code,
        run: () => wrap("`", "`", "code"),
      },
      {
        id: "link",
        label: "Link",
        hint: `${MOD}+K — or paste a URL over a selection`,
        glyph: Glyphs.link,
        run: () => wrap("[", "](https://)", "link text"),
      },
    ],
    [
      {
        id: "h2",
        label: "Section heading",
        hint: "## — becomes a contents entry",
        glyph: Glyphs.heading,
        run: () => block("## Section\n\n"),
      },
      {
        id: "h3",
        label: "Subheading",
        hint: "### — nested under the section above",
        glyph: Glyphs.subheading,
        run: () => block("### Subsection\n\n"),
      },
      {
        id: "quote",
        label: "Pull quote",
        hint: "> — set large as a section beat",
        glyph: Glyphs.quote,
        run: () => block("> A line worth pulling out\n\n"),
      },
      {
        id: "list",
        label: "List",
        hint: "- — Enter continues it, Tab indents",
        glyph: Glyphs.list,
        run: () => block("- point\n- point\n\n"),
      },
      {
        id: "rule",
        label: "Divider",
        hint: "--- — a break between movements",
        glyph: Glyphs.rule,
        run: () => block("---\n\n"),
      },
    ],
    [
      {
        id: "spoiler",
        label: "Spoiler block",
        hint: "hidden until the reader reveals it",
        glyph: Glyphs.spoiler,
        run: () => block(":::spoiler\nWhat happens in the third act…\n:::\n\n"),
      },
      {
        id: "trailer",
        label: "Trailer",
        hint: media.trailerKey
          ? "this film's trailer, inline"
          : chosen
            ? "no trailer on file for this film"
            : "pick a film first",
        glyph: Glyphs.play,
        disabled: !media.trailerKey,
        run: () => block(":::trailer\n\n"),
      },
      {
        id: "still",
        label: "Still",
        hint: media.stills.length
          ? `${media.stills.length} on file — each press inserts the next`
          : chosen
            ? "no stills on file for this film"
            : "pick a film first",
        disabled: media.stills.length === 0,
        glyph: Glyphs.image,
        run: () => {
          // Cycle: the first press inserts still 1, the next still 2… so a
          // review can use the whole set without anyone hand-editing indexes.
          const text = area.current?.value ?? value;
          const used = (text.match(/^:::\s*still/gim) ?? []).length;
          block(`:::still ${(used % media.stills.length) + 1}\n\n`);
        },
      },
      {
        id: "upload",
        label: "Upload image",
        hint: "JPEG, PNG, WebP, AVIF or GIF up to 20 MB — or paste / drop one",
        glyph: Glyphs.upload,
        run: () => fileInput.current?.click(),
      },
    ],
  ];

  return (
    <>
            <div className="mt-3">
              <EditorToolbar groups={toolGroups} />
              {/* Behind the toolbar's Upload button. Value is reset after each
                  pick so choosing the same file twice fires change twice. */}
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void uploadImages(Array.from(e.target.files));
                  e.target.value = "";
                }}
              />
            </div>

            <div
              className={
                split
                  ? "mt-3 grid gap-4 lg:grid-cols-2 lg:items-start"
                  : "mt-3"
              }
            >
            <textarea
              ref={area}
              rows={22}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              onDrop={onDrop}
              onDragOver={(e) => {
                // Without this the browser navigates to the dropped file.
                if (e.dataTransfer.types.includes("Files")) e.preventDefault();
              }}
              spellCheck
              placeholder={
                "## Space is class\n\nIn *Parasite* the camera never stops moving vertically…\n\n> The film never explains class through dialogue. You feel it.\n\n:::trailer\n\n:::spoiler\nThe basement reveal changes everything about the first hour.\n:::"
              }
              className={"w-full rounded-lg border border-line bg-background px-3 py-3 font-mono text-base leading-relaxed outline-none focus:border-accent sm:text-sm"}
            />

            {split && (
              <div
                aria-live="off"
                className="max-h-[36rem] overflow-y-auto rounded-lg border border-line bg-background p-5"
              >
                {value.trim() ? (
                  <ReviewBody content={value} media={media} />
                ) : (
                  <p className="text-sm text-muted">
                    The rendered review appears here as you type.
                  </p>
                )}
              </div>
            )}
            </div>

            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer">Formatting reference</summary>
              <ul className="mt-2 space-y-1 font-mono">
                <li>
                  {MOD}+B bold · +I italic · +E code · +K link · +S save draft · +Shift+P preview
                </li>
                <li>Enter continues a list, a numbered list, a checklist or a quote</li>
                <li>Tab / Shift+Tab indents a list item</li>
                <li>Paste a URL over selected text to link it</li>
                <li>Paste or drop an image file to upload it — ![alt](url) is inserted</li>
                <li>## Section · ### Subsection — become the table of contents</li>
                <li>&gt; line — a pull quote, set large</li>
                <li>==text== highlight · ~~text~~ strikethrough · `code`</li>
                <li>- [ ] task — a checklist item</li>
                <li>:::spoiler … ::: — hidden until the reader reveals it</li>
                <li>:::trailer — the film&apos;s trailer, inline</li>
                <li>:::still 2 — still #2 from the film</li>
              </ul>
            </details>
    </>
  );
}
