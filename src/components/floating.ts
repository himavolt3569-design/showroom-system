// Dropdown lists (the type-or-pick box and Select) open in the browser's top
// layer (popover="manual"), so nothing on the page can cover them: not the
// phone's bottom tabs, the round ＋ button, the top bar or a pop-up. Top-layer
// elements can't be placed next to their box with CSS alone, so this keeps the
// list lined up with its box: under it, or above it when there's more room
// there, never past the screen edge, and following while the page scrolls.

const GAP = 4; // px between the box and its list
const EDGE = 8; // px kept clear of the screen edge
const MAX_HEIGHT = 320; // px, as the lists were before (max-h-80)
const MIN_BELOW = 200; // px: with less room than this below, open upward if there's more room above

/**
 * Shows `list` lined up with `anchor` and keeps it there. Returns a function
 * that hides it and stops following.
 */
export function openBeside(anchor: HTMLElement, list: HTMLElement): () => void {
  const place = () => {
    const box = anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const height = viewport?.height ?? window.innerHeight;
    const below = height - box.bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const up = below < Math.min(MIN_BELOW, list.scrollHeight) && above > below;
    const room = Math.max(120, Math.min(MAX_HEIGHT, up ? above : below));

    list.style.position = "fixed";
    list.style.margin = "0";
    list.style.left = `${Math.max(EDGE, box.left)}px`;
    list.style.width = `${box.width}px`;
    list.style.maxHeight = `${room}px`;
    list.style.right = "auto";
    if (up) {
      list.style.top = "auto";
      list.style.bottom = `${height - box.top + GAP}px`;
    } else {
      list.style.bottom = "auto";
      list.style.top = `${box.bottom + GAP}px`;
    }
    list.dataset.side = up ? "top" : "bottom";
  };

  if (!list.matches(":popover-open")) list.showPopover();
  place();

  const stop = new AbortController();
  window.addEventListener("scroll", place, { passive: true, capture: true, signal: stop.signal });
  window.addEventListener("resize", place, { signal: stop.signal });
  window.visualViewport?.addEventListener("resize", place, { signal: stop.signal });
  // The list's own size changes as you type (fewer matches): place it again.
  const resize = new ResizeObserver(place);
  resize.observe(list);

  return () => {
    stop.abort();
    resize.disconnect();
    if (list.matches(":popover-open")) list.hidePopover();
  };
}

/** Classes every dropdown list shares: the PasalPal card look, scrolling inside. */
export const LIST_CLASS =
  "inset-auto overflow-y-auto rounded-card border border-divider bg-surface p-1.5 text-charcoal shadow-sheet";

/** One choice in a list: highlighted in green tint, like the side menu. */
export const optionClass = (active: boolean) =>
  `flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-body-sm ${active ? "bg-green-tint text-green" : "text-charcoal"}`;
