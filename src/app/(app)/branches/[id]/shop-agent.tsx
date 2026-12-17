"use client";

import { useState, useTransition } from "react";
import { Select } from "@/components/select";
import type { AgentProblem } from "@/lib/agents";
import type { Messages } from "@/lib/i18n";
import { Note } from "../../inventory/categories/catalog-ui";
import { setShopAgent } from "./actions";

const NONE = "none";

/**
 * An external shop's agent (T46, drawing "A shop's page: its agent"), for
 * people who may add and edit shops and aren't agents. Saved as soon as it is
 * picked; a refusal puts the old choice back and says why.
 */
export function ShopAgent({ shopId, agentId, agents, text }: {
  shopId: string;
  agentId: string | null;
  agents: { id: string; name: string }[];
  text: Messages["agents"];
}) {
  const [value, setValue] = useState(agentId ?? NONE);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);

  const pick = (next: string) => {
    const before = value;
    setValue(next);
    setNote(null);
    startTransition(async () => {
      const result = await setShopAgent(shopId, next === NONE ? null : next);
      if (result.ok) {
        setNote({ good: true, text: text.saved });
      } else {
        setValue(before);
        setNote({ good: false, text: text.fails[result.problem satisfies AgentProblem] });
      }
    });
  };

  return (
    <section aria-labelledby="shop-agent" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <label id="shop-agent" htmlFor="shop-agent-pick" className="text-label font-medium">{text.pickerLabel}</label>
      <Select
        id="shop-agent-pick" className="mt-1.5" value={value} onChange={pick} disabled={pending}
        options={[...agents.map((a) => ({ value: a.id, label: a.name })), { value: NONE, label: text.noAgent }]}
      />
      <p className="mt-2 text-caption text-text-muted">{pending ? text.saving : text.pickerNote}</p>
      {note && <Note note={note} />}
    </section>
  );
}
