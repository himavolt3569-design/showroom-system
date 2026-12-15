import type { SwitchGroup, SwitchRow } from "@/components/switch-list";
import type { Messages } from "@/lib/i18n";
import { PERMISSIONS, PERMISSION_GROUPS, type PermissionKey } from "@/lib/permission-rules";

/**
 * The permissions in their groups, as rows for <SwitchList>. `row` fills in
 * whether each is on and any note; returning null leaves it out.
 */
export function permissionGroups(
  text: Messages["permissions"],
  row: (key: PermissionKey, phase: number) => Omit<SwitchRow, "key" | "label" | "tag"> | null,
): SwitchGroup[] {
  return PERMISSION_GROUPS.map((group) => ({
    title: text.groups[group],
    rows: PERMISSIONS.filter((p) => p.group === group).flatMap((p) => {
      // A plain number: since T32 every permission is Phase 1, and the next Phase 2 one needs its tag.
      const phase: number = p.phase;
      const filled = row(p.key, phase);
      return filled ? [{ key: p.key, label: text.keys[p.key], tag: phase === 2 ? text.phase2 : undefined, ...filled }] : [];
    }),
  })).filter((g) => g.rows.length > 0);
}
