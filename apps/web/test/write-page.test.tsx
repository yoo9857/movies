// @vitest-environment jsdom
import type { Editor } from "@tiptap/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RichEditor } from "@/components/review/editor/RichEditor";
import { scoreAt } from "@/components/review/StarPicker";

describe("scoreAt", () => {
  it("reads halves across the row and never gives an accidental zero", () => {
    expect(scoreAt(0, 0, 200)).toBe(1);
    expect(scoreAt(10, 0, 200)).toBe(1);
    expect(scoreAt(150, 0, 200)).toBe(8);
    expect(scoreAt(200, 0, 200)).toBe(10);
  });
  it("holds at the ends when a finger slides past them", () => {
    expect(scoreAt(-50, 0, 200)).toBe(1);
    expect(scoreAt(900, 0, 200)).toBe(10);
  });
});

describe("the visual editor on the write page", () => {
  let box: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let editor: Editor;
  const flush: { current: (() => string | null) | null } = { current: null };
  const onChange = vi.fn();
  const onTouched = vi.fn();

  const render = (trailerKey: string | null) =>
    act(() => {
      root.render(
        <RichEditor
          value="Hello."
          onChange={onChange}
          onTouched={onTouched}
          flushRef={flush}
          onSaveShortcut={() => {}}
          uploadImage={async () => null}
          media={{ trailerKey, stills: [] }}
          onReady={(e) => {
            editor = e;
          }}
        />,
      );
    });

  beforeEach(() => {
    vi.useFakeTimers();
    onChange.mockClear();
    onTouched.mockClear();
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
    render(null);
  });
  afterEach(() => {
    act(() => root.unmount());
    box.remove();
    vi.useRealTimers();
  });

  it("reports the edit at once and the text after a pause", () => {
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size, "One"));
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size, "Two"));
    expect(onTouched).toHaveBeenCalledTimes(2);
    expect(onChange).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(400));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("hands over the last keystrokes when asked before the pause is up", () => {
    act(() => void editor.commands.insertContentAt(editor.state.doc.content.size, "Last words"));
    let text: string | null = null;
    act(() => {
      text = flush.current!();
    });
    expect(text).toContain("Last words");
  });

  // Choosing a film with a trailer rebuilds the editor. The toolbar then read
  // the destroyed one and took the page down with it (found 2026-12-25).
  it("survives the film changing under it", () => {
    render("abc123def45");
    act(() => void vi.advanceTimersByTime(50));
    expect(box.querySelector(".cx-richtext")?.textContent).toContain("Hello.");
  });
});
