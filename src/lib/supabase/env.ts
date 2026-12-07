// Supabase settings from .env.local (see .env.example). NEXT_PUBLIC_ values are
// written into the browser code at build time, so they must be read by their full name.

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is missing. Add it to .env.local (see .env.example).`);
  return value;
}

export const supabaseUrl = () =>
  required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);

export const supabasePublishableKey = () =>
  required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
