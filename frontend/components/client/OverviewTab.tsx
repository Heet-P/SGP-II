"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import type { Tab } from "@/components/client/ClientPortal";
import { Chip } from "@/components/client/Panel";
import { Button, Card, CardHeader, cx, Icon, Segmented, Stat, StatGroup } from "@/components/ui";
import { band, BANDS, type Band } from "@/lib/bands";
import { inrShort, num, pct } from "@/lib/format";
import type { GroupsResult, Insights, PitchGroup, Rate, ScenarioResult, Stage } from "@/lib/types";

// MapLibre needs the browser.
const LeadMap = dynamic(() => import("@/components/LeadMap"), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse bg-subtle" />,
});

const STAGE_COLOR: Record<Stage, string> = { New: "#94a3b8", Pitched: "#2563eb", Signed: "#16a34a", Lost: "#dc2626" };

interface Props {
  result: ScenarioResult | null;
  insights: Insights | null;
  groups: GroupsResult | null;
  company: string;
  farmName: string;
  capacity: number;
  onAdd: (mode: "one" | "csv") => void;
  onOpen: (id: string) => void;
  onPitchGroup: (g: PitchGroup) => void;
  onGoto: (tab: Tab) => void;
  onSettings: () => void;
}

export default function OverviewTab(p: Props) {
  const { result, insights } = p;
  const [focusId, setFocusId] = useState<string | null>(null);

  const stats = useMemo(() => {
    if (!result) return null;
    const eligible = result.societies.filter((s) => s.eligible);
    const bands: Record<Band, number> = { Strong: 0, Possible: 0, "Long shot": 0 };
    eligible.forEach((s) => { bands[band(s.prob)] += 1; });
    const plan = result.societies.filter((s) => s.selected);
    const mine = result.societies.filter((s) => s.source === "yours");
    const stages: Record<Stage, number> = { New: 0, Pitched: 0, Signed: 0, Lost: 0 };
    mine.forEach((s) => { if (s.stage) stages[s.stage] += 1; });
    return {
      bands,
      expected: plan.reduce((a, s) => a + s.prob, 0),
      mine: [...mine].reverse(),
      stages,
    };
  }, [result]);

  return (
    <div className="space-y-6">
      <section className="grid items-stretch gap-5 lg:grid-cols-[1fr_400px]">
        <div className="flex flex-col justify-center">
          <div className="text-[13px] font-medium text-muted">{p.company}</div>
          <h1 className="mt-1 text-[32px] leading-tight font-semibold tracking-tight">
            Your pipeline{p.farmName ? ` for ${p.farmName}` : ""} · {p.capacity} MW
          </h1>
          <p className="mt-2 max-w-xl text-[15px] text-muted">
            {result
              ? <>{num(result.kpis.eligible_count)} of {num(result.kpis.total_count)} open housing societies qualify for your farm at your price. Add the ones your team knows, and the model scores each one instantly.</>
              : "Loading your pipeline…"}
          </p>
          <button onClick={p.onSettings} className="mt-3 self-start text-[13px] font-medium text-muted transition-colors hover:text-ink">
            Change farm or pricing →
          </button>
        </div>

        <div className="relative overflow-hidden rounded-2xl bg-panel p-6 text-white">
          <div aria-hidden className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-sun/25 blur-3xl" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 text-[12px] font-medium text-panel-muted">
              <span className="live-dot h-2 w-2 rounded-full bg-green-500" /> Model is live
            </span>
            <h2 className="mt-3 text-[20px] leading-snug font-semibold tracking-tight">Score a new society in under a second</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-panel-muted">
              Type in a society&apos;s details and watch its chance to sign, savings and reasons update as you go. It joins your
              plan and pitch groups straight away.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => p.onAdd("one")}>+ Add a society</Button>
              <Button variant="ghost" className="!text-white/80 hover:!bg-white/10 hover:!text-white" onClick={() => p.onAdd("csv")}>
                Import a list (CSV)
              </Button>
            </div>
          </div>
        </div>
      </section>

      <StatGroup>
        <Stat label="Signed in past pitches" value={insights?.rate ?? null} format={pct}
          hint={insights ? `${num(insights.converted)} of ${num(insights.pitched)} pitches · sample data` : undefined} />
        <Stat label="Qualify for your farm" value={result?.kpis.eligible_count ?? null} format={num}
          hint={result ? `of ${num(result.kpis.total_count)} open societies` : undefined} />
        <Stat label="Strong leads" value={stats?.bands.Strong ?? null} format={num}
          hint={stats ? `${num(stats.bands.Possible)} possible · ${num(stats.bands["Long shot"])} long shots` : undefined}>
          {stats && <BandBar counts={stats.bands} />}
        </Stat>
        <Stat label="Your plan fills the farm" value={result ? result.kpis.used_kwh / result.kpis.capacity_kwh : null} format={pct}
          hint={result && stats ? `${num(result.kpis.selected_count)} societies · about ${stats.expected.toFixed(0)} likely to sign` : undefined} />
      </StatGroup>

      <section className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <ConversionChart insights={insights} />
        <MySocieties stats={stats} onAdd={p.onAdd} onOpen={p.onOpen} onGoto={p.onGoto} />
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader title="Where your leads are" hint="Every open society, coloured by how good a lead it is. Click one for details." />
          <div className="h-[420px] border-t border-line">
            {result ? (
              <LeadMap result={result} focusId={focusId}
                onFocus={(id) => { setFocusId(id); if (id) p.onOpen(id); }} />
            ) : <div className="h-full animate-pulse bg-subtle" />}
          </div>
        </Card>
        <TopGroups groups={p.groups} onPitch={p.onPitchGroup} onGoto={p.onGoto} />
      </section>
    </div>
  );
}

/** Eligible leads split by chance band, as one thin segmented bar. */
function BandBar({ counts }: { counts: Record<Band, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="mt-2.5 flex h-1.5 gap-[2px] overflow-hidden rounded-full" aria-hidden>
      {(Object.keys(BANDS) as Band[]).map((b) => counts[b] > 0 && (
        <span key={b} className="h-full first:rounded-l-full last:rounded-r-full" title={`${b}: ${num(counts[b])}`}
          style={{ width: `${(counts[b] / total) * 100}%`, background: BANDS[b].color }} />
      ))}
    </div>
  );
}

/** Past conversion rate by district or electricity company, against the overall rate. */
function ConversionChart({ insights }: { insights: Insights | null }) {
  const [by, setBy] = useState<"district" | "provider">("district");
  const [hover, setHover] = useState<Rate | null>(null);
  const rows = insights ? (by === "district" ? insights.by_district : insights.by_provider) : [];
  // Bars start at zero so small differences look small; the axis tops out at a round 10%.
  const top = Math.max(0.5, Math.ceil(Math.max(...rows.map((r) => r.rate), 0) * 10) / 10);

  return (
    <Card>
      <CardHeader title="Who signed before"
        hint={hover ? `${hover.name}: ${num(hover.converted)} of ${num(hover.pitched)} pitches signed (${pct(hover.rate)})`
          : "Share of past pitches that ended in a signed deal. Hover a bar for the counts."}
        action={<Segmented size="sm" value={by} onChange={setBy}
          options={[{ value: "district", label: "By district" }, { value: "provider", label: "By company" }]} />} />
      {!insights ? <div className="mx-5 mb-5 h-[300px] animate-pulse rounded-xl bg-subtle" /> : (
        <div className="px-5 pb-5">
          <div className="relative">
            <ul className="space-y-[3px]" onMouseLeave={() => setHover(null)}>
              {rows.map((r) => (
                <li key={r.name} onMouseEnter={() => setHover(r)}
                  className="grid grid-cols-[120px_1fr_40px] items-center gap-3 rounded-md py-[3px] text-[12px]">
                  <span className={cx("truncate", hover?.name === r.name ? "text-ink" : "text-muted")}>{r.name}</span>
                  <span className="relative h-3.5">
                    <span className={cx("absolute inset-y-0 left-0 rounded-r-[4px] transition-opacity",
                      hover && hover.name !== r.name ? "opacity-40" : "opacity-100")}
                      style={{ width: `${(r.rate / top) * 100}%`, background: "var(--color-sun)" }} />
                  </span>
                  <span className="text-right tabular-nums">{pct(r.rate)}</span>
                </li>
              ))}
            </ul>
            {/* Overall rate as a reference line across every bar. */}
            <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ink/50"
              style={{ left: `calc(120px + 12px + (100% - 120px - 40px - 24px) * ${insights.rate / top})` }} />
          </div>
          <div className="mt-2 grid grid-cols-[120px_1fr_40px] gap-3 text-[11px] text-faint">
            <span />
            <span className="flex justify-between tabular-nums"><span>0%</span><span>{pct(top)}</span></span>
            <span />
          </div>
          <p className="mt-2 text-[12px] text-muted">
            Dashed line: {pct(insights.rate)} of all {num(insights.pitched)} past pitches signed. Rates differ by only a few points,
            so where a society is matters less than how much it saves.
          </p>
        </div>
      )}
    </Card>
  );
}

function MySocieties({ stats, onAdd, onOpen, onGoto }: {
  stats: { mine: ScenarioResult["societies"]; stages: Record<Stage, number> } | null;
  onAdd: (mode: "one" | "csv") => void;
  onOpen: (id: string) => void;
  onGoto: (tab: Tab) => void;
}) {
  const decided = stats ? stats.stages.Signed + stats.stages.Lost : 0;
  return (
    <Card className="flex flex-col">
      <CardHeader title="Your societies" hint={stats?.mine.length ? `${num(stats.mine.length)} added by your team` : "Societies your team adds appear here"}
        action={stats?.mine.length ? <Button variant="ghost" size="sm" onClick={() => onGoto("pipeline")}>Open pipeline <Icon.arrow /></Button> : undefined} />
      {stats && stats.mine.length > 0 ? (
        <>
          <dl className="grid grid-cols-4 border-y border-line">
            {(Object.keys(STAGE_COLOR) as Stage[]).map((st, i) => (
              <div key={st} className={cx("px-4 py-3", i > 0 && "border-l border-line")}>
                <dt className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: STAGE_COLOR[st] }} />{st}
                </dt>
                <dd className="mt-1 text-[20px] leading-none font-semibold tabular-nums">{stats.stages[st]}</dd>
              </div>
            ))}
          </dl>
          <p className="px-5 pt-3 text-[13px] text-muted">
            {decided > 0
              ? <>Your sign-up rate: <span className="font-semibold text-ink">{pct(stats.stages.Signed / decided)}</span> of {decided} decided pitches.</>
              : "Mark societies as Signed or Lost in the pipeline to track your own sign-up rate."}
          </p>
          <ul className="mt-2 flex-1 px-2 pb-3">
            {stats.mine.slice(0, 5).map((s) => (
              <li key={s.id}>
                <button onClick={() => onOpen(s.id)}
                  className="grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-subtle">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{s.name}</span>
                    <span className="block truncate text-[12px] text-muted">{s.city} · saves {inrShort(s.monthly_savings)} a month</span>
                  </span>
                  <Chip color={BANDS[band(s.prob)].color}>{pct(s.prob)} · {band(s.prob)}</Chip>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 border-t border-line px-6 py-10 text-center">
          <p className="max-w-xs text-[13px] text-muted">
            Add a society you&apos;re talking to, or import your list. Each one is scored, ranked and placed in your plan.
          </p>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" onClick={() => onAdd("one")}>+ Add society</Button>
            <Button size="sm" onClick={() => onAdd("csv")}>Import CSV</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function TopGroups({ groups, onPitch, onGoto }: {
  groups: GroupsResult | null;
  onPitch: (g: PitchGroup) => void;
  onGoto: (tab: Tab) => void;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader title="Best groups to pitch" hint="Nearby societies that fill your farm together"
        action={<Button variant="ghost" size="sm" onClick={() => onGoto("groups")}>All groups <Icon.arrow /></Button>} />
      {!groups ? (
        <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-xl bg-subtle" />)}</div>
      ) : groups.groups.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-muted">No group fits this farm. Try a larger farm in settings.</p>
      ) : (
        <ul className="flex-1 space-y-2 px-5 pb-5">
          {groups.groups.slice(0, 3).map((g) => (
            <li key={`${g.rank}-${g.area}`} className="rounded-xl border border-line px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-muted">Group {g.rank} · {g.risk}</div>
                  <div className="truncate text-[15px] font-semibold tracking-tight">{g.area}</div>
                  <div className="text-[12px] text-muted">
                    {g.size} societies · saves {inrShort(g.monthly_savings)} a month · {g.simulation.signups_low}–{g.simulation.signups_high} likely to sign
                  </div>
                </div>
                <Button size="sm" onClick={() => onPitch(g)}><Icon.sparkle /> Pitch</Button>
              </div>
              {g.members.some((m) => m.source === "yours") && (
                <div className="mt-2 text-[12px] font-medium text-sun-ink">
                  Includes {g.members.filter((m) => m.source === "yours").map((m) => m.name).join(", ")}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
