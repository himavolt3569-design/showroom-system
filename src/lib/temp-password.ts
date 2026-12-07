// Temporary passwords for new staff and password resets (T5). Easy to read out
// or type from a slip of paper: two short words and four digits, such as
// "mango-river-4827". Staff must replace it at first login, and 5 wrong tries
// lock the login, so this is plenty for a password that lives a few hours.

const WORDS = [
  "apple", "bamboo", "basket", "bird", "boat", "bread", "bridge", "candle", "cloud", "copper",
  "cotton", "desk", "dragon", "drum", "eagle", "falcon", "field", "flower", "forest", "garden",
  "ginger", "glass", "gold", "honey", "island", "jungle", "kettle", "kite", "lamp", "lemon",
  "lotus", "mango", "maple", "market", "meadow", "melon", "mirror", "monkey", "moon", "orange",
  "panda", "paper", "pepper", "pillow", "planet", "pocket", "rabbit", "rain", "river", "rocket",
  "saddle", "silver", "spice", "stone", "summer", "sunny", "temple", "tiger", "tomato", "valley",
  "violet", "water", "window", "yak",
] as const;

/** A random index below `max`, from the crypto source (no Math.random). */
function randomBelow(max: number): number {
  const values = new Uint32Array(1);
  // Rejection sampling keeps every value equally likely.
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  do crypto.getRandomValues(values);
  while (values[0] >= limit);
  return values[0] % max;
}

export function makeTempPassword(): string {
  const first = WORDS[randomBelow(WORDS.length)];
  let second = WORDS[randomBelow(WORDS.length)];
  while (second === first) second = WORDS[randomBelow(WORDS.length)];
  const digits = String(randomBelow(10_000)).padStart(4, "0");
  return `${first}-${second}-${digits}`;
}

/** Passwords people choose must be at least this long (the Super Admin script uses the same). */
export const MIN_PASSWORD_LENGTH = 10;
