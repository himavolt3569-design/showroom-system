"use client";

import { CircleAlert, CircleCheck, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { dangerButton, secondaryButton } from "../staff/staff-ui";
import { addRole, deleteRole, renameRole, type RoleFormState } from "./actions";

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

/**
 * Delete a role nobody has (T7). Asks first; the role moves to Deleted items,
 * where Super Admin can restore it.
 */
export function DeleteRoleButton({ roleId, name, staffCount, text }: { roleId: string; name: string; staffCount: number; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  if (staffCount > 0) {
    return <p className="mt-4 text-caption text-text-muted">{fill(text.roleInUse, { count: staffCount })}</p>;
  }

  function remove() {
    setProblem(null);
    startTransition(async () => {
      const result = await deleteRole(roleId);
      dialog.current?.close();
      if (result.ok) router.push("/settings/permissions?view=everyone");
      else setProblem(result.reason === "inUse" ? text.roleInUseNow : text.failed);
    });
  }

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} disabled={pending} className={`${dangerButton} mt-4`}>
        <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
        {text.deleteRole}
      </button>
      {problem && (
        <p role="alert" className="mt-2 flex gap-2 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          {problem}
        </p>
      )}
      {/* "Are you sure?" (DESIGN-SYSTEM.md: filled red only inside this dialog). */}
      <dialog
        ref={dialog}
        aria-labelledby="delete-role-title"
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        <h2 id="delete-role-title" className="text-heading">{fill(text.deleteRoleTitle, { role: name })}</h2>
        <p className="mt-2 text-body-sm text-text-muted">{text.deleteRoleText}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{text.cancel}</button>
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className="inline-flex h-12 items-center justify-center rounded-control bg-danger px-5 text-body font-semibold text-white hover:brightness-95 disabled:cursor-wait disabled:opacity-70 md:h-10"
          >
            {text.deleteRole}
          </button>
        </div>
      </dialog>
    </>
  );
}
