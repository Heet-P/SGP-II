"use client";

import { useState } from "react";

import Panel, { Field, inputClass, NumberInput } from "@/components/client/Panel";
import { Button, Segmented } from "@/components/ui";
import { num } from "@/lib/format";
import type { FarmSite } from "@/lib/types";
import { DEFAULT_WORKSPACE, type Workspace } from "@/lib/workspace";

// Same capacity factor as backend/app/scoring.py (CUF).
const CUF = 0.19;

/** The client's company, farm and pricing; every score, plan and pitch is worked out from these. */
export default function WorkspaceSettings({ open, workspace, sites, onClose, onSave }: {
  open: boolean;
  workspace: Workspace;
  sites: FarmSite[];
  onClose: () => void;
  onSave: (w: Workspace) => void;
}) {
  const [draft, setDraft] = useState(workspace);
  const set = (patch: Partial<Workspace>) => setDraft((d) => ({ ...d, ...patch }));
  const price = (km: number) => (draft.gen_cost + draft.transfer_cost * km) * (1 + draft.markup_pct / 100);
  const ok = draft.company.trim() !== "" && draft.capacity_mw > 0 && draft.capacity_mw <= 100
    && draft.gen_cost >= 0 && draft.transfer_cost >= 0 && draft.markup_pct >= 0;

  return (
    <Panel open={open} onClose={onClose} width={480} title="Farm settings"
      description="Your scores, plan and pitches are all worked out from these."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={() => setDraft(DEFAULT_WORKSPACE)}>Reset to defaults</Button>
          <Button variant="primary" size="sm" disabled={!ok} onClick={() => onSave({ ...draft, company: draft.company.trim() })}>
            Save
          </Button>
        </>
      }>
      <div className="space-y-5">
        <Field label="Company name" hint="Used in your pitches.">
          <input value={draft.company} onChange={(e) => set({ company: e.target.value })} className={inputClass} />
        </Field>
        <div>
          <div className="mb-1.5 text-[12px] text-muted">Farm location</div>
          {sites.length > 0 && (
            <Segmented size="sm" value={draft.site_id} onChange={(v) => set({ site_id: v })}
              options={sites.map((s) => ({ value: s.id, label: s.name.replace(" (reference site)", "").replace(" / MMR", "") }))} />
          )}
        </div>
        <Field label="Farm size" hint={`Makes about ${num(draft.capacity_mw * 1000 * 24 * 30 * CUF)} units a month on average.`}>
          <NumberInput value={draft.capacity_mw} step={0.5} unit="MW" onChange={(v) => set({ capacity_mw: v })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Cost to make a unit">
            <NumberInput value={draft.gen_cost} step={0.1} unit="₹" onChange={(v) => set({ gen_cost: v })} />
          </Field>
          <Field label="Carrying cost">
            <NumberInput value={draft.transfer_cost} step={0.01} unit="₹/km" onChange={(v) => set({ transfer_cost: v })} />
          </Field>
          <Field label="Your margin">
            <NumberInput value={draft.markup_pct} step={1} unit="%" onChange={(v) => set({ markup_pct: v })} />
          </Field>
        </div>
        {ok && (
          <div className="rounded-xl bg-subtle px-4 py-3 text-[13px]">
            <div className="text-[12px] text-muted">Your price per unit</div>
            <div className="mt-1.5 grid grid-cols-3 gap-3 tabular-nums">
              {[0, 30, 100].map((km) => (
                <div key={km}>
                  <div className="text-[18px] font-semibold tracking-tight">₹{price(km).toFixed(2)}</div>
                  <div className="text-[11px] text-muted">{km === 0 ? "at the farm" : `${km} km away`}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
