import type { ToggleEvent } from "react";

const GAP = 8; // px between the button and its menu
const EDGE = 8; // px kept clear of the screen edge
const following = new WeakMap<HTMLElement, AbortController>();

/**
 * Use as a popover's onToggle: opens it just under the button that opened it,
 * lined up with that button's right edge, and keeps it there while the page
 * scrolls or the window resizes. (Menus open in the browser's top layer, so CSS
 * alone can't place them next to their button in every browser.)
 */
export function openUnderButton(event: ToggleEvent<HTMLElement>) {
  const popover = event.currentTarget;
  following.get(popover)?.abort();
  following.delete(popover);
  if (event.newState !== "open") return;

  const button = document.querySelector<HTMLElement>(`[popovertarget="${popover.id}"]`);
  if (!button) return;

  const place = () => {
    const box = button.getBoundingClientRect();
    popover.style.top = `${box.bottom + GAP}px`;
    popover.style.right = `${Math.max(EDGE, window.innerWidth - box.right)}px`;
  };
  place();

  const stop = new AbortController();
  window.addEventListener("scroll", place, { passive: true, capture: true, signal: stop.signal });
  window.addEventListener("resize", place, { signal: stop.signal });
  following.set(popover, stop);
}
