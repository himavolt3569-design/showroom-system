import { ShieldCheck } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { permissionGroups } from "@/components/permission-groups";
import { SwitchList } from "@/components/switch-list";
import { loadAgentOf } from "@/lib/agents";
import { getCurrentUser } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { fill, messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { nepalDate } from "@/lib/nepali-date";
import { isShopKey } from "@/lib/permission-rules";
import { loadPermissionSetup, loadPersonSwitches } from "@/lib/permissions";
import { loadBalances } from "@/lib/shop-bills";
import { normalShopPct } from "@/lib/shops";
import { getStaff } from "@/lib/staff";
import { resetPersonSwitch, setPersonSwitch } from "../../permissions/actions";
import { rs } from "../../../suppliers/supplier-ui";
import { updateStaff } from "../actions";
import { LoginCard } from "../login-card";
import { StaffForm } from "../staff-form";
import { BackLink, NoAccess, RoleLabel, StatusBadge } from "../staff-ui";
import { AgentCard } from "./agent-card";
import { Title } from "@/components/visual";

// One staff member: details and role, their login, and their own permission
// switches (T6 layer 3: Manager A ≠ Manager B).

export default function StaffMemberPage({ params }: PageProps<"/settings/staff/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StaffMemberContent params={params} />
    </Suspense>
  );
}

async function StaffMemberContent({ params }: Pick<PageProps<"/settings/staff/[id]">, "params">) {
  const [{ id }, me, dates] = await Promise.all([params, getCurrentUser(), getDates()]);
  const { staff: text, permissions: ptext, agents: atext, agentMoney: mtext } = messagesFor(dates.lang);

  if (me.role !== "super_admin") {
    return (
      <>
        <BackLink text={text} />
        <NoAccess text={text} />
      </>
    );
  }

  const [member, setup] = await Promise.all([getStaff(id), loadPermissionSetup()]);
  if (!member) notFound();
  const isStaff = member.role !== "super_admin";
  const [switches, agent] = isStaff
    ? await Promise.all([
      loadPersonSwitches({ id: member.id, roleId: member.roleId, isActive: member.isActive, isSuperAdmin: false }, setup),
      loadAgentOf(member.id),
    ])
    : [[], null];
  const [balances, shopPct] = await Promise.all([agent?.shopIds.length ? loadBalances() : null, agent ? normalShopPct() : 25]);
  const owes = agent?.shopIds.reduce((sum, id) => sum + (balances?.get(id)?.owes ?? 0), 0) ?? 0;

  const offDate = member.switchedOffAt ? formatDay(nepalDate(new Date(member.switchedOffAt)), dates) : null;
  const roleName = member.roleName ?? text.noRole;

  const groups = permissionGroups(ptext, (key) => {
    const s = switches.find((sw) => sw.key === key);
    if (!s || isShopKey(key)) return null; // shop switches never reach staff
    switch (s.effective.source) {
      case "locked":
        return { on: false, disabled: true, note: ptext.onlySuperAdmin, noteTone: "locked" };
      case "global_off":
        return { on: false, disabled: true, note: ptext.offForEveryone, noteTone: "locked" };
      case "person":
        return { on: s.effective.allowed, note: ptext.ownSwitch, noteTone: "own", canReset: true };
      default:
        return { on: s.effective.allowed, note: `${ptext.fromRole}: ${roleName}`, noteTone: "muted" };
    }
  });

  return (
    <>
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <Title className="text-title">{member.fullName}</Title>
        <p className="mt-1 flex flex-wrap items-center gap-3 text-body-sm">
          <RoleLabel member={member} text={text} />
          <StatusBadge member={member} text={text} />
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <StaffForm
          key={member.roleId ?? "none"}
          mode="edit"
          action={updateStaff.bind(null, member.id)}
          values={{ fullName: member.fullName, email: member.email, phone: member.phone, roleId: member.roleId }}
          photoUrl={member.photoUrl}
          roles={isStaff ? setup.roles.filter((r) => !r.isShop) : undefined}
          text={text}
        />
        <LoginCard member={member} isMe={member.id === me.id} offDate={offDate} text={text} />
        {isStaff && (
          <AgentCard
            key={agent?.bag.id ?? "off"}
            profileId={member.id}
            bag={agent?.bag ?? null}
            shops={agent ? { count: agent.shopIds.length, owes: rs(owes) } : null}
            pct={agent?.pct ?? null}
            name={member.fullName}
            shopPct={shopPct}
            text={atext}
            moneyText={mtext}
          />
        )}

        <section className="rounded-card bg-surface p-5 shadow-card md:p-6 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-heading">
            <ShieldCheck size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
            {ptext.personTitle}
          </h2>
          {isStaff ? (
            <>
              <p className="mt-1 mb-4 text-body-sm text-text-muted">{fill(ptext.personText, { role: roleName })}</p>
              <SwitchList
                key={member.roleId ?? "none"}
                groups={groups}
                onChange={setPersonSwitch.bind(null, member.id)}
                onReset={resetPersonSwitch.bind(null, member.id)}
                resetLabel={ptext.useRole}
                failedText={ptext.failed}
              />
            </>
          ) : (
            <p className="mt-2 text-body-sm text-text-muted">{ptext.superAdminAll}</p>
          )}
        </section>
      </div>
    </>
  );
}
