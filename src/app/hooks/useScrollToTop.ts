// hooks/useScrollToTop.ts
import { useLayoutEffect, RefObject } from "react";
import { useLocation } from "react-router";

function forceScrollTop(el: Element | null | undefined) {
  if (!el) return;
  const htmlEl = el as HTMLElement;
  const prevBehavior = htmlEl.style?.scrollBehavior;
  if (htmlEl.style) {
    htmlEl.style.scrollBehavior = "auto";
  }
  el.scrollTop = 0;
  if (htmlEl.style) {
    htmlEl.style.scrollBehavior = prevBehavior || "";
  }
}

export function useScrollToTop(containerRef?: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    const resetAllScrolls = () => {
      forceScrollTop(containerRef?.current);
      forceScrollTop(document.scrollingElement);
      forceScrollTop(document.documentElement);
      forceScrollTop(document.body);

      let parent = containerRef?.current?.parentElement;
      while (parent) {
        if (parent.scrollTop > 0) {
          forceScrollTop(parent);
        }
        parent = parent.parentElement;
      }

      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    };

    resetAllScrolls();
    const raf1 = requestAnimationFrame(() => {
      resetAllScrolls();
      requestAnimationFrame(resetAllScrolls);
    });
    const timer = window.setTimeout(resetAllScrolls, 120);

    return () => {
      cancelAnimationFrame(raf1);
      clearTimeout(timer);
    };
  }, [pathname, containerRef]);
}
