import type {
  ClassifyResult, DatasetPage, FarmSite, GroupsResult, Insights, Language, Meta, ModelCard, NewSociety, Pitch, PipelineTrend, Preview,
  Reason, ScenarioParams, ScenarioResult, Society, SocietyInput, Stage, Tone,
} from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

// Readable names for the fields FastAPI reports in validation errors.
const FIELD_NAMES: Record<string, string> = {
  name: "Society name", city: "City", current_provider: "Electricity company", num_flats: "Flats",
  avg_monthly_consumption_kwh: "Electricity used a month", current_tariff_rs_per_unit: "Price paid per unit",
  building_age_years: "Building age", contact_name: "Contact person", capacity_mw: "Farm size",
};

/** FastAPI's `detail`: a string for our own errors, or a list of field problems from validation (422). */
function readDetail(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return null;
  return detail.map((d: { loc?: (string | number)[]; msg?: string; input?: unknown }) => {
    const field = String(d.loc?.[d.loc.length - 1] ?? "");
    const row = d.loc?.find((x) => typeof x === "number");
    const msg = (d.msg ?? "is not valid").replace(/^Input should be/, "must be").replace(/^Value error, /, "");
    return `${row !== undefined ? `Row ${Number(row) + 1}: ` : ""}${FIELD_NAMES[field] ?? field} ${msg}`;
  }).join(". ");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) {
    // FastAPI puts a readable message in `detail`; show it rather than just the status.
    const detail = await res.json().then((b) => readDetail(b?.detail)).catch(() => null);
    throw new Error(detail ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

const post = (body: unknown, signal?: AbortSignal, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

export const getFarmSites = () => request<FarmSite[]>("/api/farm-sites");

export const runScenario = (params: ScenarioParams, signal?: AbortSignal) =>
  request<ScenarioResult>("/api/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

export const getModelCard = () => request<ModelCard>("/api/model");

export const classifySociety = (input: SocietyInput, signal?: AbortSignal) =>
  request<ClassifyResult>("/api/classify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });

export const getDataset = (
  query: { page: number; page_size: number; q?: string; outcome?: string; role?: string },
  signal?: AbortSignal,
) => {
  const params = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
  );
  return request<DatasetPage>(`/api/dataset?${params}`, { signal });
};

export interface Explanation {
  id: string;
  contributions: { feature: string; value: number }[];
  strength: string;
  weakness: string | null;
  reasons: Reason[];
}

// Pass the scenario's distance and offer so the reasoning matches the scenario's score.
export const getExplanation = (s: Pick<Society, "id" | "distance_km" | "offer">, signal?: AbortSignal) =>
  request<Explanation>(
    `/api/societies/${encodeURIComponent(s.id)}/explain?distance_km=${s.distance_km}&offer=${s.offer}`,
    { signal },
  );

export const classifyBatch = (societies: SocietyInput[]) =>
  request<{ results: ClassifyResult[] }>("/api/classify/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ societies }),
  });

export const getGroups = (params: ScenarioParams, signal?: AbortSignal) =>
  request<GroupsResult>("/api/groups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal,
  });

export const getMeta = () => request<Meta>("/api/meta");

export const getInsights = () => request<Insights>("/api/insights");

export const getPipelineTrend = (days: number, signal?: AbortSignal) =>
  request<PipelineTrend>(`/api/pipeline-trend?days=${days}`, { signal });

export const previewSociety = (society: NewSociety, params: ScenarioParams, signal?: AbortSignal) =>
  request<Preview>("/api/preview", post({ society, params }, signal));

export const addSociety = (society: NewSociety) => request<{ id: string }>("/api/my-societies", post(society));

export const addSocieties = (societies: NewSociety[]) =>
  request<{ added: number }>("/api/my-societies/batch", post({ societies }));

export const setStage = (id: string, stage: Stage) =>
  request<{ id: string; stage: Stage }>(`/api/my-societies/${encodeURIComponent(id)}`, post({ stage }, undefined, "PATCH"));

export const deleteSociety = (id: string) =>
  request<{ id: string }>(`/api/my-societies/${encodeURIComponent(id)}`, { method: "DELETE" });

export const writePitch = (
  body: { ids: string[]; params: ScenarioParams; language: Language; tone: Tone; company: string },
  signal?: AbortSignal,
) => request<Pitch>("/api/pitch", post(body, signal));
