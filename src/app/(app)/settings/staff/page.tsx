import { ChevronRight, Pencil, Plus, UserCog } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { fill, messagesFor, type Messages } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { listStaff, type StaffMember } from "@/lib/staff";
import { NoAccess, RoleLabel, StaffPhoto, StatusBadge, heroButton } from "./staff-ui";
import { Title } from "@/components/visual";

// Staff (T5): Super Admin's list of office logins. Laid out like the mockup's
// Product List: title and an orange Add button, then a table card. On a phone
// the table becomes list cards (DESIGN-SYSTEM.md section 8). Staff with "See the
// staff list" (T6) get the same list without the add and edit buttons.

export default function StaffPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StaffContent />
    </Suspense>
  );
}

async function StaffContent() {
  const [me, lang] = await Promise.all([getCurrentUser(), getLang()]);
  const { nav, staff: text } = messagesFor(lang);
  const canManage = me.role === "super_admin";
  const canSee = canManage || (await can("staff.view"));

  const header = (
    <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <Title path="/settings/staff" className="text-title">{nav.staff}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      {canManage && (
        <Link href="/settings/staff/new" className={`${heroButton} max-md:hidden`}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
          {text.add}
        </Link>
      )}
    </div>
  );

  if (!canSee) {
    return (
      <>
        {header}
        <NoAccess text={text} />
      </>
    );
  }

  const people = await listStaff();

  return (
    <>
      {header}

      <section className="rounded-card bg-surface px-4 py-3.5 shadow-card">
        <h2 className="flex items-center gap-2 text-heading">
          <UserCog size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {text.listTitle}
        </h2>

        {people.length <= 1 && <p className="mt-2 text-body-sm text-text-muted">{text.empty}</p>}

        {/* Laptop and tablet: the table. */}
        <div className="mt-2.5 overflow-x-auto max-md:hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-label font-semibold whitespace-nowrap">
                <th className="px-3.5 py-2">{text.colPhoto}</th>
                <th className="px-2.5 py-2">{text.colName}</th>
                <th className="px-2.5 py-2">{text.colEmail}</th>
                <th className="px-2.5 py-2">{text.colPhone}</th>
                <th className="px-2.5 py-2">{text.colRole}</th>
                <th className="px-2.5 py-2">{text.colStatus}</th>
                {canManage && <th className="px-2.5 py-2">{text.colAction}</th>}
              </tr>
            </thead>
            <tbody className="text-body-sm">
              {people.map((person) => (
                <tr key={person.id} className="border-t border-divider">
                  <td className="px-3.5 py-1.5"><StaffPhoto member={person} size="sm" /></td>
                  <td className="px-2.5 py-1.5 font-medium">{person.fullName}</td>
                  <td className="px-2.5 py-1.5 break-all">{person.email}</td>
                  <td className="px-2.5 py-1.5 whitespace-nowrap">{person.phone ?? "—"}</td>
                  <td className="px-2.5 py-1.5 whitespace-nowrap"><RoleLabel member={person} text={text} /></td>
                  <td className="px-2.5 py-1.5"><StatusBadge member={person} text={text} /></td>
                  {canManage && <td className="px-2.5 py-1.5">
                    <Link
                      href={`/settings/staff/${person.id}`}
                      aria-label={fill(text.edit, { name: person.fullName })}
                      title={fill(text.edit, { name: person.fullName })}
                      className="flex size-9 items-center justify-center rounded-control text-green hover:bg-green-tint"
                    >
                      <Pencil size={19} strokeWidth={1.9} aria-hidden="true" />
                    </Link>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phone: list cards. */}
        <ul className="mt-2 flex flex-col md:hidden">
          {people.map((person) => (
            <li key={person.id} className="border-t border-divider first:border-t-0">
              {canManage ? (
                <Link
                  href={`/settings/staff/${person.id}`}
                  aria-label={fill(text.edit, { name: person.fullName })}
                  className="flex items-center gap-3 py-3"
                >
                  <PersonCard person={person} text={text} />
                  <ChevronRight size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-text-muted" />
                </Link>
              ) : (
                <div className="flex items-center gap-3 py-3">
                  <PersonCard person={person} text={text} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Phone: the round orange + above the bottom tabs (DESIGN-SYSTEM.md section 8). */}
      {canManage && <Link
        href="/settings/staff/new"
        aria-label={text.add}
        className="fixed right-4 bottom-20 z-20 flex size-14 items-center justify-center rounded-full bg-tangerine text-charcoal shadow-sheet md:hidden"
      >
        <Plus size={28} strokeWidth={2.2} aria-hidden="true" />
      </Link>}
    </>
  );
}

function PersonCard({ person, text }: { person: StaffMember; text: Messages["staff"] }) {
  return (
    <>
      <StaffPhoto member={person} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium">{person.fullName}</span>
        <span className="block truncate text-body-sm text-text-muted">{person.phone ?? person.email}</span>
        <span className="mt-1 flex flex-wrap items-center gap-2 text-caption">
          <StatusBadge member={person} text={text} />
          <RoleLabel member={person} text={text} />
        </span>
      </span>
    </>
  );
}
