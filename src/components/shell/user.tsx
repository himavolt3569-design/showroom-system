/** Who is logged in, as the shell shows them. The real login comes in T4. */
export type ShellUser = { name: string; role: string };

/** A round badge with the person's first letter. Staff photos come in T5. */
export function Avatar({ user, className }: { user: ShellUser; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full text-body font-semibold ${className}`}
    >
      {user.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
