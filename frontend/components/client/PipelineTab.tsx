"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Chip } from "@/components/client/Panel";
import { Button, Card, cx, Icon, Meter, Segmented } from "@/components/ui";
import { setStage } from "@/lib/api";
import { band, BANDS, bandColor, type Band } from "@/lib/bands";
import { inrShort, num, pct } from "@/lib/format";
import type { ScenarioResult, Society, Stage } from "@/lib/types";

const PAGE = 50;
type Sort = "best" | "prob" | "monthly_savings";

interface Props {
  result: ScenarioResult | null;
  stages: Stage[];
  onOpen: (id: string) => void;
  onAdd: (mode: "one" | "csv") => void;
  onChanged: () => void;
}

/** The client's own societies and every open lead, ranked, searchable and filterable by chance band. */
export default function PipelineTab({ result, stages, onOpen, onAdd, onChanged }: Props) {
  const [view, setView] = useState<"yours" | "all">("yours");
  const [query, setQuery] = useState("");
  const [bandFilter, setBandFilter] = useState<"all" | Band>("all");
  const [sort, setSort] = useState<Sort>("best");
  const [limit, setLimit] = useState(PAGE);

  const mineCount = result?.societies.filter((s) => s.source === "yours").length ?? 0;

  const rows = useMemo(() => {
    if (!result) return [];
    const q = query.trim().toLowerCase();
    const list = result.societies.filter((s) =>
      (view === "yours" ? s.source === "yours" : s.eligible)
      && (bandFilter === "all" || band(s.prob) === bandFilter)
      && (!q || s.name.toLowerCase().includes(q) || s.city.toLowerCase().includes(q)));
    // "Best first" is the plan's own ranking: chance to sign × savings.
    return list.sort((a, b) => (sort === "best" ? b.priority_score - a.priority_score : b[sort] - a[sort]));
  }, [result, view, query, bandFilter, sort]);

  const changeStage = async (s: Society, stage: Stage) => {
    try {
      await setStage(s.id, stage);
      onChanged();
    } catch (e) {
      toast.error("Couldn't update the stage", { description: (e as Error).message });
    }
  };

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight">Pipeline</h1>
          <p className="mt-1 text-[14px] text-muted">
            {view === "yours" ? "Societies your team added, best first. Update each one's stage as talks move on."
              : "Every open society that qualifies for your farm, best first: chance to sign × savings."}
          </p>
        </div>
        <Segmented value={view} onChange={(v) => { setView(v); setLimit(PAGE); }} options={[
          { value: "yours", label: <>Your societies <span className="text-faint tabular-nums">{mineCount}</span></> },
          { value: "all", label: <>All open leads <span className="text-faint tabular-nums">{num(result?.kpis.eligible_count ?? 0)}</span></> },
        ]} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex h-8 min-w-[220px] flex-1 items-center gap-2 rounded-lg bg-subtle px-2.5 text-muted focus-within:ring-2 focus-within:ring-sun/40">
            <Icon.search />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Search by society or city"
              className="h-full w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
          </div>
          <Segmented size="sm" value={bandFilter} onChange={(v) => { setBandFilter(v); setLimit(PAGE); }} options={[
            { value: "all", label: "Any chance" },
            ...(Object.keys(BANDS) as Band[]).map((b) => ({
              value: b,
              label: <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: BANDS[b].color }} />{b}</span>,
            })),
          ]} />
          <Segmented size="sm" value={sort} onChange={setSort} options={[
            { value: "best", label: "Best first" },
            { value: "prob", label: "Chance" },
            { value: "monthly_savings", label: "Savings" },
          ]} />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_150px_110px_130px] gap-4 border-y border-line bg-canvas px-5 py-2 text-[11px] font-medium text-muted max-md:grid-cols-[minmax(0,1fr)_110px]">
          <span>Society</span>
          <span>Chance to sign</span>
          <span className="text-right max-md:hidden">Saves a month</span>
          <span className="max-md:hidden">{view === "yours" ? "Stage" : "Plan"}</span>
        </div>

        {!result ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-11 animate-pulse rounded-lg bg-subtle" />)}</div>
        ) : rows.length === 0 ? (
          view === "yours" && mineCount === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="max-w-sm text-[14px] text-muted">No societies yet. Add the ones your team is talking to and the model scores them instantly.</p>
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => onAdd("one")}>+ Add society</Button>
                <Button onClick={() => onAdd("csv")}>Import CSV</Button>
              </div>
            </div>
          ) : <p className="px-5 py-12 text-center text-[13px] text-muted">Nothing matches these filters.</p>
        ) : (
          <ul>
            {rows.slice(0, limit).map((s) => (
              <li key={s.id} className="border-b border-line/70 last:border-0">
                <div role="button" tabIndex={0} onClick={() => onOpen(s.id)}
                  onKeyDown={(e) => { if (e.key === "Enter") onOpen(s.id); }}
                  className="grid cursor-pointer grid-cols-[minmax(0,1fr)_150px_110px_130px] items-center gap-4 px-5 py-2.5 transition-colors hover:bg-subtle max-md:grid-cols-[minmax(0,1fr)_110px]">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{s.name}</span>
                    <span className="block truncate text-[12px] text-muted">
                      {s.city} · {num(s.num_flats)} flats · {Math.round(s.distance_km)} km
                    </span>
                  </span>
                  <span className="flex items-center gap-2.5">
                    <span className="w-9 text-[13px] font-medium tabular-nums" style={{ color: bandColor(s.prob) }}>{pct(s.prob)}</span>
                    <Meter value={s.prob} color={bandColor(s.prob)} className="flex-1" />
                  </span>
                  <span className="text-right text-[13px] tabular-nums max-md:hidden">{inrShort(s.monthly_savings)}</span>
                  <span className="max-md:hidden" onClick={(e) => e.stopPropagation()}>
                    {view === "yours" ? (
                      <select value={s.stage || "New"} onChange={(e) => changeStage(s, e.target.value as Stage)}
                        aria-label={`Stage for ${s.name}`}
                        className="h-7 rounded-md bg-subtle px-2 text-[12px] outline-none focus:ring-2 focus:ring-sun/40">
                        {stages.map((st) => <option key={st}>{st}</option>)}
                      </select>
                    ) : (
                      <span className={cx(!s.selected && "opacity-70")}>
                        <Chip color={s.selected ? "#16a34a" : undefined}>{s.selected ? "In plan" : `#${num(s.rank)}`}</Chip>
                      </span>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows.length > limit && (
          <div className="border-t border-line px-5 py-3 text-center">
            <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
              Show more ({num(rows.length - limit)} left)
            </Button>
          </div>
        )}
      </Card>
    </section>
  );
}
