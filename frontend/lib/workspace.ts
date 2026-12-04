"use client";

import { useEffect, useState } from "react";

import type { ScenarioParams } from "./types";

/** The client's farm and pricing. Kept in the browser; every score and pitch is worked out from it. */
export interface Workspace {
  company: string;
  site_id: string;
  capacity_mw: number;
  gen_cost: number;
  transfer_cost: number;
  markup_pct: number;
}

export const DEFAULT_WORKSPACE: Workspace = {
  company: "Demo Solar Co.",
  site_id: "pune",
  capacity_mw: 5,
  gen_cost: 3.5,
  transfer_cost: 0.03,
  markup_pct: 25,
};

const KEY = "solarleads.workspace";

/** Scenario parameters for this workspace; eligibility rules stay at the platform defaults. */
export const toParams = (w: Workspace): ScenarioParams => ({
  site_id: w.site_id,
  capacity_mw: w.capacity_mw,
  gen_cost: w.gen_cost,
  use_distance: true,
  transfer_cost: w.transfer_cost,
  markup_pct: w.markup_pct,
  max_distance_km: 200,
  max_age_years: 35,
  min_active_pct: 50,
  top_n: 20,
});

/** The workspace, loaded from localStorage after mount (`ready` is false until then). */
export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>(DEFAULT_WORKSPACE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists after mount
      if (saved) setWorkspace({ ...DEFAULT_WORKSPACE, ...JSON.parse(saved) });
    } catch {
      // A corrupt entry falls back to the defaults.
    }
    setReady(true);
  }, []);

  const save = (w: Workspace) => {
    setWorkspace(w);
    localStorage.setItem(KEY, JSON.stringify(w));
  };

  return { workspace, ready, save };
}
