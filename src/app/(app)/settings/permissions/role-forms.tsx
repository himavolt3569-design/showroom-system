"use client";

import { CircleCheck, Plus } from "lucide-react";
import { useActionState } from "react";
import type { Messages } from "@/lib/i18n";
import { addRole, renameRole, type RoleFormState } from "./actions";

type Text = Messages["permissions"];
const field = "h-11 min-w-0 flex-1 rounded-control border border-input-border bg-surface px-3 text-body-sm aria-invalid:border-danger";

function Problem({ state, text }: { state: RoleFormState; text: Text }) {
  if (state.status === "idle" || state.status === "saved") return null;
  return <p role="alert" className="mt-1.5 text-caption text-danger">{text[state.status]}</p>;
}

/** Type a name, press Add: the new role opens with every switch off. */
export function AddRoleForm({ text }: { text: Text }) {
  const [state, action, pending] = useActionState(addRole, { status: "idle" } as RoleFormState);
  return (
    <form action={action}>
      <label htmlFor="new-role" className="sr-only">{text.newRoleName}</label>
      <div className="flex gap-2">
        <input id="new-role" name="name" maxLength={40} required placeholder={text.newRoleName} aria-invalid={state.status !== "idle" || undefined} className={field} />
        <button
          type="submit"
          disabled={pending}
          aria-label={text.addRole}
          title={text.addRole}
          className="flex size-11 shrink-0 items-center justify-center rounded-control bg-green text-white hover:bg-green-hover disabled:cursor-wait disabled:opacity-70"
        >
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <Problem state={state} text={text} />
    </form>
  );
}

export function RenameRoleForm({ roleId, name, text }: { roleId: string; name: string; text: Text }) {
  const [state, action, pending] = useActionState(renameRole.bind(null, roleId), { status: "idle" } as RoleFormState);
  return (
    <form action={action} className="mt-3 max-w-md">
      <label htmlFor="role-name" className="text-label">{text.roleName}</label>
      <div className="mt-1 flex gap-2">
        <input id="role-name" name="name" maxLength={40} required defaultValue={name} aria-invalid={(state.status !== "idle" && state.status !== "saved") || undefined} className={field} />
        <button
          type="submit"
          disabled={pending}
          className="h-11 shrink-0 rounded-control border border-green px-4 text-body-sm font-semibold text-green hover:bg-green-tint disabled:cursor-wait disabled:opacity-70"
        >
          {pending ? text.saving : text.rename}
        </button>
      </div>
      <Problem state={state} text={text} />
      {state.status === "saved" && (
        <p role="status" className="mt-1.5 flex items-center gap-1 text-caption text-good">
          <CircleCheck size={14} strokeWidth={2} aria-hidden="true" />
          {name}
        </p>
      )}
    </form>
  );
}
