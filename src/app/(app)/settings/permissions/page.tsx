import { Globe, ShieldCheck, UsersRound } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { permissionGroups } from "@/components/permission-groups";
import { SwitchList } from "@/components/switch-list";
import { getCurrentUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { isShopKey, isSuperAdminOnly } from "@/lib/permission-rules";
import { loadPermissionSetup } from "@/lib/permissions";
import { setGlobalSwitch, setRoleSwitch } from "./actions";
import { AddRoleForm, DeleteRoleButton, RenameRoleForm } from "./role-forms";
import { Title } from "@/components/visual";

// Permissions (T6): the roles on the left, the switches on the right. "For
// everyone" is layer 1; each role is layer 2. Layer 3 (one person) is on that
// person's Staff page. Super Admin only.

export default function PermissionsPage({ searchParams }: PageProps<"/settings/permissions">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PermissionsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PermissionsContent({ searchParams }: Pick<PageProps<"/settings/permissions">, "searchParams">) {
  const [me, lang, { view }] = await Promise.all([getCurrentUser(), getLang(), searchParams]);
  const { nav, staff: stext, permissions: text } = messagesFor(lang);

  const header = (
    <div className="mt-2 mb-4">
      <Title path="/settings/permissions" className="text-title">{nav.permissions}</Title>
      <p className="text-body-sm text-text-muted">{text.subtitle}</p>
    </div>
  );
  if (me.role !== "super_admin") {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{stext.noAccess}</p>
        </section>
      </>
    );
  }

  const setup = await loadPermissionSetup();
  const role = setup.roles.find((r) => r.id === view) ?? (view === "everyone" ? undefined : setup.roles[0]);
  const showEveryone = !role;

  const groups = showEveryone
    ? permissionGroups(text, (key) =>
        isSuperAdminOnly(key)
          ? { on: false, disabled: true, note: text.onlySuperAdmin, noteTone: "locked" }
          : { on: setup.globalOn.get(key) ?? true },
      )
    : permissionGroups(text, (key) =>
        // The Shop login role has only the shop switches; other roles never get them (T57).
        isShopKey(key) !== role.isShop
          ? null
          : isSuperAdminOnly(key)
          ? { on: false, disabled: true, note: text.onlySuperAdmin, noteTone: "locked" }
          : setup.globalOn.get(key) === false
            ? { on: setup.roleSwitches.get(role.id)?.get(key) ?? false, note: text.offForEveryone, noteTone: "locked" }
            : { on: setup.roleSwitches.get(role.id)?.get(key) ?? false },
      );

  const item = (active: boolean) =>
    `flex items-center gap-3 rounded-control px-3 py-2.5 text-body-sm ${active ? "bg-green-tint font-semibold text-green" : "hover:bg-surface-muted"}`;

  return (
    <>
      {header}
      <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <nav aria-label={text.rolesTitle} className="rounded-card bg-surface p-3 shadow-card">
          <Link href="/settings/permissions?view=everyone" aria-current={showEveryone ? "page" : undefined} className={item(showEveryone)}>
            <Globe size={20} strokeWidth={1.9} aria-hidden="true" />
            <span className="flex-1">{text.everyone}</span>
          </Link>
          <h2 className="mt-3 px-3 pb-1 text-label text-text-muted">{text.rolesTitle}</h2>
          <ul>
            {setup.roles.map((r) => (
              <li key={r.id}>
                <Link href={`/settings/permissions?view=${r.id}`} aria-current={r.id === role?.id ? "page" : undefined} className={item(r.id === role?.id)}>
                  <UsersRound size={20} strokeWidth={1.9} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  <span className="text-caption font-normal text-text-muted">
                    {r.staffCount === 1 ? text.oneStaff : fill(text.staffCount, { count: r.staffCount })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-2 border-t border-divider px-1 pt-3">
            <AddRoleForm text={text} />
          </div>
        </nav>

        <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
          <h2 className="flex items-center gap-2 text-heading">
            {showEveryone ? (
              <Globe size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
            ) : (
              <ShieldCheck size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
            )}
            {showEveryone ? text.everyone : role.name}
          </h2>
          <p className="mt-1 text-body-sm text-text-muted">
            {showEveryone ? text.everyoneText : role.isShop ? text.shopRoleText : fill(text.roleText, { role: role.name })}
          </p>
          {!showEveryone && <RenameRoleForm key={role.id} roleId={role.id} name={role.name} text={text} />}
          <div className="mt-4">
            <SwitchList
              key={role?.id ?? "everyone"}
              groups={groups}
              onChange={showEveryone ? setGlobalSwitch : setRoleSwitch.bind(null, role.id)}
              failedText={text.failed}
            />
          </div>
          {!showEveryone && !role.isShop && (
            <div className="mt-2 border-t border-divider pt-1">
              <DeleteRoleButton key={role.id} roleId={role.id} name={role.name} staffCount={role.staffCount} text={text} />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
