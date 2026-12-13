"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { NEPAL, type Spot } from "@/lib/validation/shop";

// A small map to place a branch on (T28): tap it and the pin goes there.
// Without `onPick` it only shows the pin (a branch's own page, T29).
// Leaflet itself is loaded only once the map is on screen, so the form stays
// fast for everyone who never opens "More".

// shortcut: OpenStreetMap's own free server, no key but no promise either; if it gets slow or blocks us, ask CARTO for its free key and change this address.
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
// Must stay visible (OpenStreetMap's rule). A new tab, so a half-filled form isn't lost.
const CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

const PIN = `<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor" stroke="white" stroke-width="1.5" aria-hidden="true"><path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3" fill="white" stroke="none"/></svg>`;

export function SpotMap({ spot, onPick, label }: {
  spot: Spot | null;
  /** Left out: only to look at. */
  onPick?: (spot: Spot) => void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const tapped = useRef<Spot | null>(null);
  const [ready, setReady] = useState<{ L: typeof Leaflet; map: Leaflet.Map } | null>(null);

  const tap = useEffectEvent(({ lat, lng }: Spot) => {
    const at = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    tapped.current = at;
    onPick?.(at);
  });

  useEffect(() => {
    let map: Leaflet.Map | undefined;
    let gone = false;
    const seen = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      const L = await import("leaflet");
      if (gone || !box.current) return;
      const nepal = L.latLngBounds([NEPAL.south, NEPAL.west], [NEPAL.north, NEPAL.east]);
      // Room around Nepal, or the first view would fill the limit and a drag would snap back.
      map = L.map(box.current, { minZoom: 5, maxBounds: nepal.pad(0.5) }).fitBounds(nepal);
      map.attributionControl.setPrefix(false);
      L.tileLayer(TILES, { maxZoom: 19, attribution: CREDIT }).addTo(map);
      map.on("click", (event) => {
        if (nepal.contains(event.latlng)) tap(event.latlng);
      });
      setReady({ L, map });
    });
    seen.observe(box.current!);
    return () => {
      gone = true;
      seen.disconnect();
      map?.remove();
      setReady(null);
    };
  }, []);

  const lat = spot?.lat;
  const lng = spot?.lng;
  useEffect(() => {
    if (!ready || lat === undefined || lng === undefined) return;
    const { L, map } = ready;
    const icon = L.divIcon({ html: PIN, className: "text-green", iconSize: [36, 36], iconAnchor: [18, 34] });
    const pin = L.marker([lat, lng], { icon, interactive: false, keyboard: false }).addTo(map);
    // Go to a place that was typed, pasted or found; a tapped one is already in view.
    const go = () => map.setView([lat, lng], 16);
    if (tapped.current?.lat !== lat || tapped.current.lng !== lng) {
      go();
      // Leaflet ignores the move while a zoom is still running: go when it ends.
      if (!map.getBounds().contains([lat, lng])) map.once("zoomend", go);
    }
    return () => {
      map.off("zoomend", go);
      pin.remove();
    };
  }, [ready, lat, lng]);

  return (
    // "isolate" keeps Leaflet's high z-indexes under the top bar and the bottom tabs.
    <div
      ref={box}
      role="group"
      aria-label={label}
      className="isolate h-60 w-full overflow-hidden rounded-card border border-input-border bg-surface-muted md:h-72 [&_.leaflet-tile-pane]:brightness-105 [&_.leaflet-tile-pane]:saturate-50"
    />
  );
}
