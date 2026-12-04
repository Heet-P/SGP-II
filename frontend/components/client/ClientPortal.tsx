"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Toaster } from "sonner";

import AddSociety from "@/components/client/AddSociety";
import OverviewTab from "@/components/client/OverviewTab";
import PipelineTab from "@/components/client/PipelineTab";
import PitchGroups from "@/components/client/PitchGroups";
import { PitchDeck } from "@/components/client/PitchDeck";
import PitchStudio, { type PitchTarget } from "@/components/client/PitchStudio";
import SocietyPanel from "@/components/client/SocietyPanel";
import WorkspaceSettings from "@/components/client/WorkspaceSettings";
import { Button, cx, Icon } from "@/components/ui";
import { getFarmSites, getGroups, getInsights, getMeta, runScenario } from "@/lib/api";
import { num } from "@/lib/format";
import type { FarmSite, GroupsResult, Insights, Meta, Pitch, PitchGroup, ScenarioResult } from "@/lib/types";
import { toParams, useWorkspace } from "@/lib/workspace";

export type Tab = "overview" | "pipeline" | "groups";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "pipeline", label: "Pipeline" },
  { id: "groups", label: "Pitch groups" },
];

/**
 * The SolarLeads app for a solar farm business: its pipeline of housing societies, a live score for
 * any society it adds, groups to pitch together, and AI-written pitches.
 */
export default function ClientPortal() {
  const { workspace, ready, save } = useWorkspace();
  const params = useMemo(() => toParams(workspace), [workspace]);

  const [meta, setMeta] = useState<Meta | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [sites, setSites] = useState<FarmSite[]>([]);
  // Bumped whenever the client's own societies change, so the plan and groups are fetched again.
  const [version, setVersion] = useState(0);
  // Results remember which request they answer, so "loading" is simply "the latest one isn't back yet".
  const key = `${JSON.stringify(params)}#${version}`;
  const [scenario, setScenario] = useState<{ key: string; data: ScenarioResult } | null>(null);
  const [groups, setGroups] = useState<{ key: string; data: GroupsResult } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>("overview");
  const [adding, setAdding] = useState<"one" | "csv" | null>(null);
  // `n` gives the settings form a fresh copy of the workspace each time it opens.
  const [settings, setSettings] = useState({ open: false, n: 0 });
  const [openId, setOpenId] = useState<string | null>(null);
  const [pitchFor, setPitchFor] = useState<PitchTarget | null>(null);
  // Slides replace the pitch panel while they're shown; closing them brings the panel back.
  const [deck, setDeck] = useState<{ pitch: Pitch; title: string; target: PitchTarget } | null>(null);

  useEffect(() => {
    getMeta().then(setMeta).catch(() => {});
    getInsights().then(setInsights).catch(() => {});
    getFarmSites().then(setSites).catch(() => {});
  }, []);

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    runScenario(params, ctrl.signal)
      .then((data) => {
        setScenario({ key, data });
        setError(null);
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    // Groups take a second or two, so they load separately and never hold up the rest.
    getGroups(params, ctrl.signal).then((data) => setGroups({ key, data })).catch(() => {});
    return () => ctrl.abort();
  }, [params, ready, key]);

  const result = scenario?.data ?? null;
  const farm = sites.find((s) => s.id === workspace.site_id);
  const farmName = farm ? farm.name.replace(" (reference site)", "") : "";
  const open = result?.societies.find((s) => s.id === openId) ?? null;
  const refresh = () => setVersion((v) => v + 1);
  const openSettings = () => setSettings((s) => ({ open: true, n: s.n + 1 }));

  const pitchGroup = (g: PitchGroup) => setPitchFor({
    ids: g.members.map((m) => m.id),
    title: `Group ${g.rank} · ${g.area}`,
    subtitle: `${g.size} societies · ${num(g.flats)} flats, pitched together`,
  });

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-6 px-5">
          <Link href="/" className="flex items-center gap-2 text-[14px] font-semibold tracking-tight">
            <span className="grid h-6 w-6 place-items-center rounded-md bg-sun text-[12px]">☀</span>
            SolarLeads
          </Link>
          <nav className="flex items-center gap-1 max-md:hidden">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={cx("h-8 rounded-lg px-3 text-[13px] font-medium transition-colors",
                  tab === t.id ? "bg-subtle text-ink" : "text-muted hover:text-ink")}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={openSettings} title="Farm settings"
              className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-subtle hover:text-ink max-sm:hidden">
              <Icon.sliders />
              <span className="font-medium text-ink">{workspace.company}</span>
              <span>{farmName ? `${farmName} · ` : ""}{workspace.capacity_mw} MW</span>
            </button>
            <Link href="/dashboard" className="hidden h-8 items-center rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-subtle hover:text-ink lg:flex">
              Model lab ↗
            </Link>
            <Button variant="primary" onClick={() => setAdding("one")}>+ Add society</Button>
          </div>
        </div>
        {/* Tabs move under the bar on small screens. */}
        <nav className="flex gap-1 px-5 pb-2 md:hidden">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={cx("h-7 rounded-lg px-2.5 text-[12px] font-medium", tab === t.id ? "bg-subtle text-ink" : "text-muted")}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1240px] px-5 pt-8 pb-16">
        {error && (
          <div className="mb-6 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-800">
            Couldn&apos;t reach the SolarLeads service ({error}). Please try again in a moment.
          </div>
        )}

        {tab === "overview" && (
          <OverviewTab result={result} insights={insights} groups={groups?.data ?? null} company={workspace.company}
            farmName={farmName} capacity={workspace.capacity_mw}
            onAdd={(mode) => setAdding(mode)} onOpen={setOpenId} onPitchGroup={pitchGroup}
            onGoto={setTab} onSettings={openSettings} />
        )}
        {tab === "pipeline" && (
          <PipelineTab result={result} stages={meta?.stages ?? []} onOpen={setOpenId}
            onAdd={(mode) => setAdding(mode)} onChanged={refresh} />
        )}
        {tab === "groups" && (
          <section>
            <div className="mb-5">
              <h1 className="text-[26px] font-semibold tracking-tight">Pitch these together</h1>
              <p className="mt-1 max-w-2xl text-[14px] text-muted">
                Nearby societies grouped so one field team can visit them, each group sized to fill your {workspace.capacity_mw} MW
                farm{groups ? ` (${num(groups.data.capacity_kwh)} units a month)` : ""}. Groups with the biggest likely savings come first.
              </p>
            </div>
            <PitchGroups groups={groups?.data.groups ?? null} loading={groups?.key !== key} onPitch={pitchGroup} />
          </section>
        )}

        <p className="mt-14 text-[12px] text-faint">
          Chances to sign come from a model trained on past pitches in the SolarLeads sample data, which is partly
          synthetic. They are estimates to help you decide who to call first, not guarantees. Plans and groups are chosen
          with integer linear programming; group ranges come from a Monte Carlo simulation.
        </p>
      </main>

      <AddSociety mode={adding} onClose={() => setAdding(null)} onMode={setAdding} meta={meta} params={params}
        farmName={farmName} result={result} groups={groups?.data ?? null} onAdded={refresh}
        onOpen={(id) => { setAdding(null); setOpenId(id); }}
        onPitch={(t) => { setAdding(null); setPitchFor(t); }}
        onViewPipeline={() => { setAdding(null); setTab("pipeline"); }} />

      <SocietyPanel society={open} total={result?.kpis.eligible_count ?? 0} stages={meta?.stages ?? []}
        onClose={() => setOpenId(null)} onChanged={refresh}
        onPitch={(t) => { setOpenId(null); setPitchFor(t); }} />

      <PitchStudio target={pitchFor} onClose={() => setPitchFor(null)} params={params} company={workspace.company}
        ai={meta?.pitch ?? null}
        onPresent={(pitch, title) => { if (pitchFor) setDeck({ pitch, title, target: pitchFor }); setPitchFor(null); }} />
      {deck && <PitchDeck pitch={deck.pitch} title={deck.title} onClose={() => { setPitchFor(deck.target); setDeck(null); }} />}

      <WorkspaceSettings key={settings.n} open={settings.open} workspace={workspace} sites={sites}
        onClose={() => setSettings((s) => ({ ...s, open: false }))}
        onSave={(w) => { save(w); setSettings((s) => ({ ...s, open: false })); }} />

      <Toaster position="bottom-right" toastOptions={{ className: "!rounded-xl !border-0 !shadow-[var(--shadow-pop)] !text-[13px]" }} />
    </div>
  );
}
