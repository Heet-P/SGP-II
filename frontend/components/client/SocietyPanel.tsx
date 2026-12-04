"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import Panel, { Chip } from "@/components/client/Panel";
import type { PitchTarget } from "@/components/client/PitchStudio";
import Reasons from "@/components/client/Reasons";
import { Button, Icon, Meter, Segmented } from "@/components/ui";
import { deleteSociety, getExplanation, setStage, type Explanation } from "@/lib/api";
import { band, bandColor } from "@/lib/bands";
import { inrShort, num, pct } from "@/lib/format";
import type { Society, Stage } from "@/lib/types";

interface Props {
  society: Society | null;
  total: number;
  stages: Stage[];
  onClose: () => void;
  onChanged: () => void;
  onPitch: (t: PitchTarget) => void;
}

/** One society: its score, the reasons behind it, its sales stage, and a way to pitch it. */
export default function SocietyPanel({ society, total, stages, onClose, onChanged, onPitch }: Props) {
  // Keep showing the last society while the panel slides closed.
  const [shown, setShown] = useState<Society | null>(society);
  const [why, setWhy] = useState<Explanation | null>(null);
  if (society && society !== shown) setShown(society);

  useEffect(() => {
    if (!society) return;
    const ctrl = new AbortController();
    getExplanation(society, ctrl.signal).then(setWhy).catch(() => {});
    return () => ctrl.abort();
  }, [society]);

  const s = shown;
  const mine = s?.source === "yours";
  const explanation = why && s && why.id === s.id ? why : null;

  const changeStage = async (stage: Stage) => {
    if (!s) return;
    try {
      await setStage(s.id, stage);
      setShown({ ...s, stage });
      onChanged();
      toast.success(`${s.name}: ${stage}`);
    } catch (e) {
      toast.error("Couldn't update the stage", { description: (e as Error).message });
    }
  };

  const remove = async () => {
    if (!s || !window.confirm(`Remove ${s.name} from your pipeline?`)) return;
    try {
      await deleteSociety(s.id);
      onClose();
      onChanged();
      toast.success("Removed", { description: s.name });
    } catch (e) {
      toast.error("Couldn't remove it", { description: (e as Error).message });
    }
  };

  return (
    <Panel open={society !== null} onClose={onClose} width={460}
      title={s?.name ?? ""}
      description={s ? `${s.city} · ${s.provider} · ${num(s.num_flats)} flats` : undefined}
      badge={s && (
        <span className="flex flex-wrap gap-1.5">
          <Chip color={bandColor(s.prob)}>{band(s.prob)} lead</Chip>
          {mine && <Chip color="#111214">Your society</Chip>}
          <Chip>{s.selected ? "In your farm plan" : s.eligible ? "Qualifies" : "Doesn't qualify"}</Chip>
        </span>
      )}
      footer={s && (
        <>
          {mine ? <Button variant="ghost" size="sm" onClick={remove}>Remove</Button> : <span />}
          <Button variant="primary" size="sm"
            onClick={() => onPitch({ ids: [s.id], title: s.name, subtitle: `${s.city} · ${num(s.num_flats)} flats` })}>
            <Icon.sparkle /> Write a pitch
          </Button>
        </>
      )}>
      {s && (
        <div className="space-y-7">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="text-[12px] text-muted">Chance to sign</div>
              <div className="mt-1 text-[32px] leading-none font-semibold tracking-tight tabular-nums" style={{ color: bandColor(s.prob) }}>
                {pct(s.prob)}
              </div>
              <Meter value={s.prob} color={bandColor(s.prob)} className="mt-3" />
            </div>
            <div>
              <div className="text-[12px] text-muted">Society saves</div>
              <div className="mt-1 text-[32px] leading-none font-semibold tracking-tight tabular-nums">{inrShort(s.monthly_savings)}</div>
              <div className="mt-2.5 text-[12px] text-muted">a month · {inrShort(s.savings_per_flat)} per flat</div>
            </div>
          </div>

          {mine && stages.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-faint uppercase">Stage</h4>
              <Segmented size="sm" value={s.stage || "New"} onChange={changeStage} options={stages.map((st) => ({ value: st, label: st }))} />
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-5 text-[13px]">
            <Fact label="Pays today" value={`₹${s.tariff.toFixed(2)}/unit`} />
            <Fact label="Your price" value={`₹${s.offer.toFixed(2)}/unit`} />
            <Fact label="From your farm" value={`${Math.round(s.distance_km)} km`} />
            <Fact label="Building age" value={`${s.age} years`} />
            <Fact label="Uses a month" value={`${num(s.consumption_kwh)} units`} />
            <Fact label="Rank" value={s.eligible ? `#${num(s.rank)} of ${num(total)}` : s.reason} />
          </dl>

          <div>
            <h4 className="mb-3 text-[11px] font-semibold tracking-[0.1em] text-faint uppercase">Why this score</h4>
            {explanation ? <Reasons reasons={explanation.reasons} /> : <div className="h-32 animate-pulse rounded-xl bg-subtle" />}
          </div>
        </div>
      )}
    </Panel>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  );
}
