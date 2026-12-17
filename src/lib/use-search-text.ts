"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/**
 * A list's search text, kept in the address as `?q=` (T43), so Back from a row
 * returns to the same searched list. replaceState adds no history entry, so
 * every key press can write it; the other parts of the address stay.
 */
export function useSearchText(): [string, (text: string) => void] {
  const start = useSearchParams().get("q") ?? "";
  const [text, setText] = useState(start);
  const change = (next: string) => {
    setText(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("q", next);
    else params.delete("q");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  };
  return [text, change];
}
