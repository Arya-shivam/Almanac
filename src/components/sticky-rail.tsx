"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "@/utils/cx";

const MARGIN_PX = 20;

/**
 * Right-rail container that scrolls naturally with the page until its bottom
 * edge reaches the bottom of the viewport, then stays pinned while the taller
 * left column continues scrolling (just like X/Linear side rails).
 */
export function StickyRail({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [stickyTop, setStickyTop] = useState<number>(MARGIN_PX);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const scrollParent = el.closest(".almanac-scroll-body") as HTMLElement | null;

    const update = () => {
      const viewportH = scrollParent ? scrollParent.clientHeight : window.innerHeight;
      const railH = el.offsetHeight;
      if (railH <= viewportH - MARGIN_PX * 2) {
        setStickyTop(MARGIN_PX);
      } else {
        // Negative sticky top lets the rail scroll until its bottom hits MARGIN_PX from the viewport bottom, then lock.
        setStickyTop(Math.round(viewportH - railH - MARGIN_PX));
      }
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (scrollParent) ro.observe(scrollParent);
    window.addEventListener("resize", update, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <aside
      ref={ref}
      style={{ top: `${stickyTop}px` }}
      className={cx("flex min-w-0 flex-col gap-5 xl:sticky xl:self-start", className)}
    >
      {children}
    </aside>
  );
}
