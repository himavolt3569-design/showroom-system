import { notFound } from "next/navigation";

// Where the proxy sends a wrong, switched-off or replaced price list link
// (T19), with a 404. The page itself is always "not found", so the build stores
// its prerendered shell as a 404 too: `next start` answers with the stored
// shell's status, which would otherwise overwrite the proxy's 404 with a 200.
// The words ("This price list link is not available") are in not-found.tsx,
// the tab title in layout.tsx.

// Nothing here to navigate to instantly: the page never renders, so the dev
// check for instant navigations can only report the 404 as an error.
export const instant = false;

export default function PriceLinkNotAvailablePage(): never {
  notFound();
}
