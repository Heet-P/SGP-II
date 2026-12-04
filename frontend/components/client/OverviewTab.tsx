"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import AnimatedNumber from "@/components/AnimatedNumber";
import type { Tab } from "@/components/client/ClientPortal";
import LineChart from "@/components/client/LineChart";
import { Chip } from "@/components/client/Panel";
import { Button, Card, CardHeader, cx, Icon, Meter, Segmented } from "@/components/ui";
import { getPipelineTrend } from "@/lib/api";
import { band, BANDS, type Band } from "@/lib/bands";
import { inrShort, num, pct } from "@/lib/format";
import { STAGE_COLOR } from "@/lib/stages";
import type { Driver, DriverPoint, GroupsResult, Insights, PipelineTrend, PitchGroup, Rate, ScenarioResult, Stage } from "@/lib/types";

// MapLibre needs the browser.
const LeadMap = dynamic(() => import("@/components/LeadMap"), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse bg-subtle" />,
});

const STAGES: Stage[] = ["New", "Pitched", "Signed", "Lost"];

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

type Stats = {
  bands: Record<Band, number>;
  expected: number;
  mine: ScenarioResult["societies"];
  stages: Record<Stage, number>;
};

const greetingNow = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const noSubscribe = () => () => {};

export default function OverviewTab(p: Props) {
  const { result, insights } = p;
  const [focusId, setFocusId] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const [trend, setTrend] = useState<{ key: string; data: PipelineTrend } | null>(null);
  // The time of day is only known in the browser; the prerendered page says "Welcome back".
  const greeting = useSyncExternalStore(noSubscribe, greetingNow, () => "Welcome back");

  const stats = useMemo<Stats | null>(() => {
    if (!result) return null;
    const bands: Record<Band, number> = { Strong: 0, Possible: 0, "Long shot": 0 };
    result.societies.filter((s) => s.eligible).forEach((s) => { bands[band(s.prob)] += 1; });
    const mine = result.societies.filter((s) => s.source === "yours");
    const stages: Record<Stage, number> = { New: 0, Pitched: 0, Signed: 0, Lost: 0 };
    mine.forEach((s) => { if (s.stage) stages[s.stage] += 1; });
    return {
      bands,
      expected: result.societies.filter((s) => s.selected).reduce((a, s) => a + s.prob, 0),
      mine: [...mine].reverse(),
      stages,
    };
  }, [result]);

  // Reload the trend when the range changes or the pipeline does (a new result follows every change).
  const trendKey = `${days}:${stats ? STAGES.map((s) => stats.stages[s]).join(",") : ""}`;
  useEffect(() => {
    const ctrl = new AbortController();
    getPipelineTrend(days, ctrl.signal).then((data) => setTrend({ key: trendKey, data })).catch(() => {});
    return () => ctrl.abort();
  }, [days, trendKey]);

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium text-muted">{p.company}</div>
          <h1 className="mt-1 text-[30px] leading-tight font-semibold tracking-tight">
            {greeting}. Here&apos;s your pipeline{p.farmName ? ` for ${p.farmName}` : ""}.
          </h1>
          <p className="mt-1.5 max-w-2xl text-[14px] text-muted">
            Find the societies most likely to sign, see how your pitches are moving, and fill your {p.capacity} MW farm.{" "}
            <button onClick={p.onSettings} className="font-medium text-ink underline-offset-2 hover:underline">Change farm or pricing</button>
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => p.onAdd("csv")}>Import CSV</Button>
          <Button variant="primary" onClick={() => p.onAdd("one")}>+ Add society</Button>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={<KpiIcon.users />} label="Qualified societies" value={result?.kpis.eligible_count} format={num}
          sub={result ? `of ${num(result.kpis.total_count)} open societies` : undefined}>
          {result && (
            <div className="mt-3 flex items-center gap-3">
              <Meter value={result.kpis.eligible_count / result.kpis.total_count} color="var(--color-sun)" className="flex-1 !h-1.5" />
              <span className="text-[12px] text-muted tabular-nums">{pct(result.kpis.eligible_count / result.kpis.total_count)}</span>
            </div>
          )}
        </Kpi>
        <Kpi icon={<KpiIcon.target />} label="Strong leads" value={stats?.bands.Strong} format={num} accent
          sub={stats ? `${BANDS.Strong.desc} chance to sign` : undefined}>
          {stats && <div className="mt-3 text-[12px] text-muted">{num(stats.bands.Possible)} possible · {num(stats.bands["Long shot"])} long shots</div>}
        </Kpi>
        <Kpi icon={<KpiIcon.trend />} label="Past sign-up rate" value={insights?.rate} format={pct}
          sub={insights ? `${num(insights.converted)} of ${num(insights.pitched)} past pitches` : undefined}>
          {insights && <div className="mt-3 text-[12px] text-faint">From the sample data the model learned on</div>}
        </Kpi>
        <Kpi icon={<KpiIcon.bolt />} label={`Your ${p.capacity} MW farm`} value={result ? result.kpis.used_kwh / result.kpis.capacity_kwh : undefined}
          format={(v) => `${pct(v)} filled`}
          sub={result && stats ? `by ${num(result.kpis.selected_count)} societies in your plan` : undefined}>
          {stats && <div className="mt-3 text-[12px] text-muted">About {stats.expected.toFixed(0)} of them likely to sign</div>}
        </Kpi>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <SignDrivers insights={insights} />
        <TrendCard trend={trend?.data ?? null} loading={trend?.key !== trendKey} days={days} onDays={setDays}
          hasSocieties={(stats?.mine.length ?? 0) > 0} onAdd={p.onAdd} />
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        <SalesPipeline stats={stats} trend={trend?.data ?? null} insights={insights} onOpen={p.onOpen} onGoto={p.onGoto} onAdd={p.onAdd} />
        <LeadBreakdown stats={stats} eligible={result?.kpis.eligible_count ?? 0} />
        <QuickInsights result={result} insights={insights} stats={stats} groups={p.groups} />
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

// ------------------------------------------------------------------ KPI cards

function Kpi({ icon, label, value, format, sub, accent, children }: {
  icon: React.ReactNode;
  label: string;
  value: number | undefined;
  format: (v: number) => string;
  sub?: string;
  accent?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Card className={cx("p-5", accent && "bg-gradient-to-br from-sun-soft/70 to-surface")}>
      <div className="flex items-center gap-2.5 text-[13px] font-medium">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-sun-soft text-sun-ink">{icon}</span>
        {label}
      </div>
      <div className="mt-3 text-[34px] leading-none font-semibold tracking-tight tabular-nums">
        {value == null ? <span className="text-faint">—</span> : <AnimatedNumber value={value} format={format} duration={700} />}
      </div>
      {sub && <div className="mt-1.5 truncate text-[13px] text-muted">{sub}</div>}
      {children}
    </Card>
  );
}

// ------------------------------------------------------------------ what makes a society sign

const DRIVERS: Record<Driver, {
  tab: string;
  tick: (v: number) => string;
  range: (d: DriverPoint) => string;
  low: string;
  high: string;
}> = {
  savings: {
    tab: "Savings",
    tick: (v) => inrShort(v),
    range: (d) => `Saves ${inrShort(d.low)} to ${inrShort(d.high)} a month`,
    low: "saving the least",
    high: "saving the most",
  },
  flats: {
    tab: "Size",
    tick: (v) => `${Math.round(v)}`,
    range: (d) => `${num(d.low)} to ${num(d.high)} flats`,
    low: "with the fewest flats",
    high: "with the most flats",
  },
  distance: {
    tab: "Distance",
    tick: (v) => `${Math.round(v)} km`,
    range: (d) => `${Math.round(d.low)} to ${Math.round(d.high)} km from the farm`,
    low: "nearest the farm",
    high: "farthest from the farm",
  },
};

type DriverView = Driver | "district" | "provider";

function SignDrivers({ insights }: { insights: Insights | null }) {
  const [view, setView] = useState<DriverView>("savings");
  const options = [
    ...(Object.keys(DRIVERS) as Driver[]).map((d) => ({ value: d as DriverView, label: DRIVERS[d].tab })),
    { value: "district" as DriverView, label: "District" },
    { value: "provider" as DriverView, label: "Company" },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader title="What makes a society sign"
        hint="Share of past pitches that signed"
        action={<Segmented size="sm" value={view} onChange={setView} options={options} />} />
      {!insights ? <div className="mx-5 mb-5 h-[300px] animate-pulse rounded-xl bg-subtle" />
        : view === "district" || view === "provider" ? <RateBars insights={insights} by={view} />
          : <DriverCurve insights={insights} driver={view} />}
    </Card>
  );
}

function DriverCurve({ insights, driver }: { insights: Insights; driver: Driver }) {
  const pts = insights.drivers[driver];
  const d = DRIVERS[driver];
  const first = pts[0];
  const last = pts[pts.length - 1];
  const ratio = last.rate / first.rate;
  return (
    <div className="flex flex-1 flex-col px-5 pb-5">
      <div className="flex items-end gap-6">
        <Figure label={cap(d.low)} value={pct(first.rate)} />
        <Icon.arrow className="mb-2 text-faint" />
        <Figure label={cap(d.high)} value={pct(last.rate)} strong />
        <p className="ml-auto max-w-[220px] text-right text-[12px] leading-snug text-muted max-sm:hidden">
          {ratio >= 1.15 ? `${ratio.toFixed(1)}× as likely to sign.`
            : ratio <= 0.87 ? `${(1 / ratio).toFixed(1)}× less likely to sign.`
              : "Only a small difference."}
          {" "}Each point is one eighth of past pitches.
        </p>
      </div>
      <div className="mt-4">
        <LineChart ariaLabel={`Share signed by ${d.tab.toLowerCase()}`} height={220} area
          series={[{ key: driver, label: "signed", color: "var(--color-sun)", values: pts.map((x) => x.rate) }]}
          xLabels={pts.map(d.range)}
          xTick={(i) => (i % 2 === 0 || i === pts.length - 1 ? d.tick(pts[i].mid) : null)}
          yFormat={pct}
          reference={{ value: insights.rate, label: `Average ${pct(insights.rate)}` }}
          extra={(i) => `${num(pts[i].converted)} of ${num(pts[i].pitched)} pitches`} />
      </div>
    </div>
  );
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

function Figure({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-[12px] text-muted">{label}</div>
      <div className={cx("mt-0.5 text-[28px] leading-none font-semibold tracking-tight tabular-nums", !strong && "text-ink/60")}>{value}</div>
    </div>
  );
}

/** Past sign-up rate by district or company: ranked bars with the overall rate marked. */
function RateBars({ insights, by }: { insights: Insights; by: "district" | "provider" }) {
  const rows = by === "district" ? insights.by_district : insights.by_provider;
  const [hover, setHover] = useState<Rate | null>(null);
  const top = Math.max(0.5, Math.ceil(Math.max(...rows.map((r) => r.rate), 0) * 10) / 10);
  const spread = rows.length ? rows[0].rate - rows[rows.length - 1].rate : 0;
  return (
    <div className="px-5 pb-5">
      <p className="mb-3 text-[12px] text-muted">
        {hover ? `${hover.name}: ${num(hover.converted)} of ${num(hover.pitched)} pitches signed (${pct(hover.rate)})`
          : `Rates differ by only ${Math.round(spread * 100)} points, so where a society is matters much less than what it saves.`}
      </p>
      <div className="relative">
        <ul className="space-y-[3px]" onMouseLeave={() => setHover(null)}>
          {rows.map((r) => (
            <li key={r.name} onMouseEnter={() => setHover(r)}
              className="grid grid-cols-[120px_1fr_40px] items-center gap-3 py-[2px] text-[12px]">
              <span className={cx("truncate", hover?.name === r.name ? "text-ink" : "text-muted")}>{r.name}</span>
              <span className="relative h-3 rounded-r-[4px] bg-subtle">
                <span className={cx("absolute inset-y-0 left-0 rounded-r-[4px] transition-opacity",
                  hover && hover.name !== r.name ? "opacity-40" : "opacity-100")}
                  style={{ width: `${(r.rate / top) * 100}%`, background: "var(--color-sun)" }} />
              </span>
              <span className="text-right tabular-nums">{pct(r.rate)}</span>
            </li>
          ))}
        </ul>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ink/50"
          style={{ left: `calc(120px + 12px + (100% - 120px - 40px - 24px) * ${insights.rate / top})` }} />
      </div>
      <div className="mt-2 grid grid-cols-[120px_1fr_40px] gap-3 text-[11px] text-faint">
        <span />
        <span className="flex justify-between tabular-nums"><span>0%</span><span>Dashed line: average {pct(insights.rate)}</span><span>{pct(top)}</span></span>
        <span />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ pipeline over time

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function TrendCard({ trend, loading, days, onDays, hasSocieties, onAdd }: {
  trend: PipelineTrend | null;
  loading: boolean;
  days: number;
  onDays: (d: number) => void;
  hasSocieties: boolean;
  onAdd: (mode: "one" | "csv") => void;
}) {
  // Start the line on the first day anything was recorded; earlier days had no pipeline to show.
  const points = trend?.tracking_since
    ? trend.points.filter((pt, i, all) => pt.date >= trend.tracking_since! || (all[i + 1]?.date ?? "") > trend.tracking_since!)
    : [];
  const latest = trend?.points[trend.points.length - 1];

  return (
    <Card className="flex flex-col">
      <CardHeader title="Pipeline over time" hint="Your societies in each stage, from the day you started adding them"
        action={<Segmented size="sm" value={days} onChange={onDays}
          options={[{ value: 30, label: "30 days" }, { value: 182, label: "6 months" }]} />} />
      <div className={cx("flex flex-1 flex-col px-5 pb-5 transition-opacity", loading && trend && "opacity-60")}>
        {!trend ? <div className="h-[300px] animate-pulse rounded-xl bg-subtle" />
          : !hasSocieties || !latest ? (
            <Empty text="Add the societies your team is talking to. Each move from New to Pitched to Signed or Lost is recorded and shown here."
              onAdd={onAdd} />
          ) : (
            <>
              <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
                {STAGES.map((st) => (
                  <li key={st} className="flex items-baseline gap-2">
                    <span className="h-[2px] w-3.5 self-center rounded-full" style={{ background: STAGE_COLOR[st] }} />
                    <span className="text-[12px] text-muted">{st}</span>
                    <span className="text-[18px] font-semibold tabular-nums">{latest[st]}</span>
                    {trend.entered[st] > 0 && <span className="text-[11px] text-good tabular-nums">+{trend.entered[st]}</span>}
                  </li>
                ))}
              </ul>
              {points.length >= 2 ? (
                <div className="mt-4">
                  <LineChart ariaLabel="Societies in each stage over time" height={230}
                    series={STAGES.map((st) => ({ key: st, label: st, color: STAGE_COLOR[st], values: points.map((pt) => pt[st]) }))}
                    xLabels={points.map((pt) => (trend.step_days > 1 ? `Week to ${shortDate(pt.date)}` : shortDate(pt.date)))}
                    xTick={(i) => {
                      const every = Math.max(1, Math.ceil(points.length / 5));
                      return i % every === 0 || i === points.length - 1 ? shortDate(points[i].date) : null;
                    }}
                    yFormat={(v) => num(v)} />
                </div>
              ) : (
                <div className="mt-4 flex flex-1 flex-col justify-center rounded-xl bg-subtle px-5 py-8 text-center text-[13px] text-muted">
                  Tracking started on {shortDate(trend.tracking_since!)}. The line fills in day by day as you move societies
                  through the pipeline.
                </div>
              )}
              <p className="mt-3 text-[11px] text-faint">
                The +numbers are societies that entered each stage in the last {days === 30 ? "30 days" : "6 months"}.
              </p>
            </>
          )}
      </div>
    </Card>
  );
}

function Empty({ text, onAdd }: { text: string; onAdd: (mode: "one" | "csv") => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl bg-subtle px-6 py-10 text-center">
      <p className="max-w-sm text-[13px] text-muted">{text}</p>
      <div className="flex gap-2">
        <Button variant="primary" size="sm" onClick={() => onAdd("one")}>+ Add society</Button>
        <Button size="sm" onClick={() => onAdd("csv")}>Import CSV</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ your sales pipeline

function SalesPipeline({ stats, trend, insights, onOpen, onGoto, onAdd }: {
  stats: Stats | null;
  trend: PipelineTrend | null;
  insights: Insights | null;
  onOpen: (id: string) => void;
  onGoto: (tab: Tab) => void;
  onAdd: (mode: "one" | "csv") => void;
}) {
  const total = stats?.mine.length ?? 0;
  const st = stats?.stages;
  const reached = st ? st.Pitched + st.Signed + st.Lost : 0;
  const decided = st ? st.Signed + st.Lost : 0;
  return (
    <Card className="flex flex-col">
      <CardHeader title="Your sales pipeline" hint={total ? `${num(total)} ${total === 1 ? "society" : "societies"} added by your team` : "Societies your team adds appear here"}
        action={total ? <Button variant="ghost" size="sm" onClick={() => onGoto("pipeline")}>Open <Icon.arrow /></Button> : undefined} />
      {!stats ? <div className="mx-5 mb-5 h-[260px] animate-pulse rounded-xl bg-subtle" />
        : total === 0 ? <div className="flex flex-1 flex-col px-5 pb-5"><Empty text="Add a society or import your list to track it from New to Signed." onAdd={onAdd} /></div>
          : (
            <div className="flex flex-1 flex-col px-5 pb-4">
              <dl className="grid grid-cols-4 gap-2">
                {STAGES.map((s) => (
                  <div key={s} className="rounded-xl bg-subtle px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] text-muted">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STAGE_COLOR[s] }} />{s}
                    </dt>
                    <dd className="mt-1 text-[22px] leading-none font-semibold tabular-nums">{st![s]}</dd>
                    <dd className="mt-1 h-4 text-[11px] text-good tabular-nums">{trend && trend.entered[s] > 0 ? `+${trend.entered[s]}` : ""}</dd>
                  </div>
                ))}
              </dl>
              <dl className="mt-3 grid grid-cols-2 divide-x divide-line rounded-xl border border-line text-center">
                <div className="px-3 py-2.5">
                  <dd className="text-[20px] font-semibold tabular-nums">{pct(reached / total)}</dd>
                  <dt className="text-[11px] text-muted">pitched so far ({reached} of {total})</dt>
                </div>
                <div className="px-3 py-2.5">
                  <dd className="text-[20px] font-semibold tabular-nums">{decided ? pct(st!.Signed / decided) : "—"}</dd>
                  <dt className="text-[11px] text-muted">
                    {decided ? `signed of ${decided} decided` : "win rate, once decided"}{insights ? ` · past ${pct(insights.rate)}` : ""}
                  </dt>
                </div>
              </dl>
              <ul className="mt-2 -mx-2">
                {stats.mine.slice(0, 3).map((s) => (
                  <li key={s.id}>
                    <button onClick={() => onOpen(s.id)}
                      className="grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-subtle">
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">{s.name}</span>
                        <span className="block truncate text-[11px] text-muted">{s.city} · {s.stage} · saves {inrShort(s.monthly_savings)} a month</span>
                      </span>
                      <Chip color={BANDS[band(s.prob)].color}>{pct(s.prob)}</Chip>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
    </Card>
  );
}

// ------------------------------------------------------------------ lead breakdown

/** Qualifying leads split by chance band: a tall segmented bar with the figures listed under it. */
function LeadBreakdown({ stats, eligible }: { stats: Stats | null; eligible: number }) {
  const bands = Object.keys(BANDS) as Band[];
  return (
    <Card className="flex flex-col">
      <CardHeader title="Lead breakdown" hint={`The ${num(eligible)} societies that qualify, by chance to sign`} />
      {!stats ? <div className="mx-5 mb-5 h-[260px] animate-pulse rounded-xl bg-subtle" /> : (
        <div className="px-5 pb-5">
          <div className="text-[40px] leading-none font-semibold tracking-tight tabular-nums">
            <AnimatedNumber value={eligible} format={num} />
          </div>
          <div className="mt-1 text-[12px] text-muted">qualify for your farm at your price</div>
          <div className="mt-4 flex h-7 gap-[2px]" role="img"
            aria-label={bands.map((b) => `${b}: ${stats.bands[b]}`).join(", ")}>
            {bands.map((b) => {
              const share = eligible ? stats.bands[b] / eligible : 0;
              return share > 0 && (
                <span key={b} title={`${b}: ${num(stats.bands[b])} (${pct(share)})`}
                  className="flex items-center overflow-hidden rounded-[4px] px-2 text-[11px] font-semibold text-white tabular-nums"
                  style={{ width: `${share * 100}%`, background: BANDS[b].color }}>
                  {share >= 0.12 ? pct(share) : ""}
                </span>
              );
            })}
          </div>
          <ul className="mt-4 space-y-2.5">
            {bands.map((b) => (
              <li key={b} className="flex items-center gap-2.5 text-[13px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: BANDS[b].color }} />
                <span className="font-medium">{b}</span>
                <span className="text-[12px] text-muted">{BANDS[b].desc}</span>
                <span className="ml-auto font-semibold tabular-nums">{num(stats.bands[b])}</span>
                <span className="w-9 text-right text-[12px] text-muted tabular-nums">{pct(eligible ? stats.bands[b] / eligible : 0)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ quick insights

function QuickInsights({ result, insights, stats, groups }: {
  result: ScenarioResult | null;
  insights: Insights | null;
  stats: Stats | null;
  groups: GroupsResult | null;
}) {
  const save = insights?.drivers.savings;
  const best = groups?.groups[0];
  const district = insights?.by_district[0];
  const items: { icon: React.ReactNode; body: React.ReactNode }[] = [];
  if (result) items.push({ icon: <KpiIcon.users />, body: <><b>{num(result.kpis.eligible_count)}</b> societies can be pitched at your price</> });
  if (save) items.push({
    icon: <KpiIcon.trend />,
    body: <>Societies saving the most signed <b>{pct(save[save.length - 1].rate)}</b> of the time, against <b>{pct(save[0].rate)}</b> for those saving the least</>,
  });
  if (result && stats) items.push({
    icon: <KpiIcon.bolt />,
    body: <><b>{num(result.kpis.selected_count)}</b> societies fill your farm; about <b>{stats.expected.toFixed(0)}</b> are likely to sign</>,
  });
  if (best) items.push({
    icon: <KpiIcon.target />,
    body: <>Best group: <b>{best.area}</b>, {best.size} societies saving <b>{inrShort(best.monthly_savings)}</b> a month</>,
  });
  if (district) items.push({ icon: <KpiIcon.pin />, body: <>Highest past rate by district: <b>{district.name}</b> at {pct(district.rate)}</> });

  return (
    <Card className="flex flex-col">
      <CardHeader title="Quick insights" hint="From your farm settings, the model and past pitches" />
      {!items.length ? <div className="mx-5 mb-5 h-[260px] animate-pulse rounded-xl bg-subtle" /> : (
        <ul className="space-y-3.5 px-5 pb-5">
          {items.map((it, i) => (
            <li key={i} className="flex gap-3 text-[13px] leading-snug [&_b]:font-semibold [&_b]:tabular-nums">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-subtle text-muted">{it.icon}</span>
              <span className="pt-1">{it.body}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ recommended groups

function TopGroups({ groups, onPitch, onGoto }: {
  groups: GroupsResult | null;
  onPitch: (g: PitchGroup) => void;
  onGoto: (tab: Tab) => void;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader title="Recommended groups to pitch" hint="Nearby societies that fill your farm together, best first"
        action={<Button variant="ghost" size="sm" onClick={() => onGoto("groups")}>All groups <Icon.arrow /></Button>} />
      {!groups ? (
        <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-xl bg-subtle" />)}</div>
      ) : groups.groups.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-muted">No group fits this farm. Try a larger farm in settings.</p>
      ) : (
        <ul className="flex-1 space-y-2 px-5 pb-5">
          {groups.groups.slice(0, 4).map((g) => (
            <li key={`${g.rank}-${g.area}`} className="rounded-xl border border-line px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-semibold tracking-tight">Group {g.rank} · {g.area}</span>
                    <Chip color={g.risk === "Low risk" ? BANDS.Strong.color : g.risk === "Medium risk" ? BANDS.Possible.color : BANDS["Long shot"].color}>
                      {g.risk}
                    </Chip>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] text-muted tabular-nums">
                    <span>{g.size} societies</span>
                    <span>{inrShort(g.monthly_savings)} / month</span>
                    <span>{g.simulation.signups_low}–{g.simulation.signups_high} likely to sign</span>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => onGoto("groups")}>View</Button>
                  <Button size="sm" variant="primary" onClick={() => onPitch(g)}><Icon.sparkle /> Pitch group</Button>
                </div>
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

// ------------------------------------------------------------------ icons

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
  );
}

const KpiIcon = {
  users: () => <Svg><circle cx="6" cy="5.5" r="2.5" /><path d="M1.5 13.5c.5-2.5 2.3-4 4.5-4s4 1.5 4.5 4M10.5 3.2a2.5 2.5 0 0 1 0 4.6M12 9.8c1.3.6 2.2 1.9 2.5 3.7" /></Svg>,
  target: () => <Svg><circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="3" /><circle cx="8" cy="8" r=".6" fill="currentColor" /></Svg>,
  trend: () => <Svg><path d="M1.5 11.5 6 7l3 3 5.5-5.5M10.5 4.5h4v4" /></Svg>,
  bolt: () => <Svg><path d="M9 1.5 3 9h4.5L7 14.5 13 7H8.5L9 1.5Z" /></Svg>,
  pin: () => <Svg><path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14Z" /><circle cx="8" cy="6.5" r="1.5" /></Svg>,
};
