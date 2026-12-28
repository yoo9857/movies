// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What our link asks of Next's, without a router: the prefetch prop, on the element.
const status = vi.hoisted(() => ({ pending: false }));
vi.mock("next/link", () => ({
  useLinkStatus: () => status,
  default: ({ prefetch, ...props }: { prefetch?: boolean | null }) => <a data-prefetch={String(prefetch)} {...props} />,
}));

const { default: Link } = await import("@/components/Link");

let root: Root;
let link: HTMLAnchorElement;
const asks = () => link.dataset.prefetch === "null";
const point = (type: string) => act(() => void link.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body })));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  act(() => root.render(<Link href="/movies">Movies</Link>));
  link = box.querySelector("a")!;
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the site's link", () => {
  it("fetches nothing for being on the screen", () => {
    wait(60_000);
    expect(asks()).toBe(false);
  });

  it("fetches the page once a pointer rests on it", () => {
    point("pointerover");
    expect(asks()).toBe(false);
    wait(100);
    expect(asks()).toBe(true);
  });

  it("fetches nothing for a pointer that only passes over", () => {
    point("pointerover");
    wait(30);
    point("pointerout");
    wait(1_000);
    expect(asks()).toBe(false);
  });

  it("shows that the next page is on its way, outside the link so its layout stays", () => {
    status.pending = true;
    act(() => root.render(<Link href="/movies">Library</Link>));
    const line = document.querySelector('[role="status"]');
    status.pending = false;
    expect(line?.parentElement).toBe(document.body);
    expect(link.textContent).toBe("Library");
  });

  it("fetches the page for somebody on a keyboard", () => {
    act(() => link.focus());
    wait(100);
    expect(asks()).toBe(true);
  });
});
