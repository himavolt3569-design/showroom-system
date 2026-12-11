// When the language and calendar cookies need putting right (T21). The profile
// is the record; the cookies are a copy so pages never wait on the database.
// No server-only imports, so it can be tested.
import type { Dates } from "./dates";

/** True when the cookies say something other than the profile. */
export function needsSync(profile: Dates, cookie: Dates): boolean {
  return profile.lang !== cookie.lang || profile.cal !== cookie.cal;
}
