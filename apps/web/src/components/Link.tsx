"use client";

// The site's link: it fetches the next page when somebody is about to press it, and
// not because it scrolled into view.
//
// Next prefetches every visible link. Each page view here cost over twenty requests
// for menus nobody had touched, every one a render on the server and a step towards
// nginx's limit of 30 a second. `prefetch={false}`, the old answer, also gave up the
// prefetch that helps. A pointer that rests on a link for a moment is a good guess,
// and one that only passes over a list is not.
import NextLink, { useLinkStatus } from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";

const REST_MS = 65;

/** A line across the top while the next page is on its way. CSS keeps it unseen for 150 ms. */
function OnItsWay() {
  const { pending } = useLinkStatus();
  return pending ? createPortal(<div className="cx-on-its-way" role="status" aria-label="Loading" />, document.body) : null;
}

export default function Link({ onPointerEnter, onPointerLeave, onPointerCancel, onFocus, onBlur, children, ...props }: ComponentProps<typeof NextLink>) {
  const [wanted, setWanted] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const gone = () => window.clearTimeout(timer.current);
  const near = () => {
    gone();
    timer.current = window.setTimeout(() => setWanted(true), REST_MS);
  };
  useEffect(() => gone, []);

  return (
    <NextLink
      prefetch={wanted ? null : false}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        near();
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        gone();
      }}
      // A finger that starts to scroll.
      onPointerCancel={(e) => {
        onPointerCancel?.(e);
        gone();
      }}
      onFocus={(e) => {
        onFocus?.(e);
        near();
      }}
      onBlur={(e) => {
        onBlur?.(e);
        gone();
      }}
      {...props}
    >
      {children}
      <OnItsWay />
    </NextLink>
  );
}
