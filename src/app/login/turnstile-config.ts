// Cloudflare Turnstile settings, shared by the login form and its Server Action
// (see turnstile.tsx for what the check is for).

/**
 * The widget's site key from Cloudflare. It is public (every login page shows
 * it). Empty = no check: keep it empty until Supabase has the matching secret
 * key, and switch Supabase's CAPTCHA off before emptying it again, or every
 * login fails.
 */
export const TURNSTILE_SITE_KEY: string = "0x4AAAAAAGq2_jpAmnIXSqHe";

/** The form field Turnstile adds with its token (Cloudflare's default name). */
export const TURNSTILE_FIELD = "cf-turnstile-response";
