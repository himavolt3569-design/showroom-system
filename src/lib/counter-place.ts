/** The place this device's counter was last opened on by choice (T30), so a showroom's laptop stays on its own showroom. */
export const COUNTER_COOKIE = "counter_place";

/** Which place the counter sells from: the one asked for, else the device's last one, else the first (Company). */
export function counterPlace<T extends { id: string }>(places: T[], asked: string | undefined, remembered: string | undefined): T {
  return places.find((p) => p.id === asked) ?? places.find((p) => p.id === remembered) ?? places[0];
}
