// The package ships types, but its package.json "exports" hides them. Used only in tests.
declare module "@sbmdkl/nepali-date-converter" {
  export function adToBs(adDate: string): string;
  export function bsToAd(bsDate: string): string;
}
