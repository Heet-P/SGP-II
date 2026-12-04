"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import AnimatedNumber from "@/components/AnimatedNumber";
import Panel, { Field, inputClass, NumberInput, Select } from "@/components/client/Panel";
import type { PitchTarget } from "@/components/client/PitchStudio";
import Reasons from "@/components/client/Reasons";
import { Button, Card, cx, Icon, Meter, Segmented } from "@/components/ui";
import { addSocieties, addSociety, previewSociety } from "@/lib/api";
import { band, bandColor } from "@/lib/bands";
import { inrShort, num, pct } from "@/lib/format";
import type { GroupsResult, Meta, NewSociety, Preview, ScenarioParams, ScenarioResult } from "@/lib/types";

const newId = () => `C-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

const blank = (): NewSociety => ({
  id: newId(),
  name: "",
  city: "Pune",
  current_provider: "MSEDCL",
  num_flats: 240,
  avg_monthly_consumption_kwh: 53000,
  current_tariff_rs_per_unit: 10.9,
  building_age_years: 20,
  contact_name: "",
});

type NumberField = "num_flats" | "avg_monthly_consumption_kwh" | "current_tariff_rs_per_unit" | "building_age_years";
const FIELD_LABELS: Record<NumberField, string> = {
  num_flats: "Flats", avg_monthly_consumption_kwh: "Electricity used a month",
  current_tariff_rs_per_unit: "Price paid per unit", building_age_years: "Building age",
};

/** What's wrong with each number, using the same limits the backend checks (NewSociety in backend/app/store.py). */
function issues(s: NewSociety): Partial<Record<NumberField, string>> {
  const out: Partial<Record<NumberField, string>> = {};
  const whole = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;
  if (!whole(s.num_flats, 20000) || s.num_flats < 1) out.num_flats = "Enter a whole number from 1 to 20,000.";
  if (!(s.avg_monthly_consumption_kwh > 0)) out.avg_monthly_consumption_kwh = "Enter the units used a month.";
  if (!(s.current_tariff_rs_per_unit > 0)) out.current_tariff_rs_per_unit = "Enter today's price per unit.";
  if (!whole(s.building_age_years, 150)) out.building_age_years = "Enter whole years, from 0 to 150.";
  return out;
}

const valid = (s: NewSociety) => Object.keys(issues(s)).length === 0;

interface Props {
  mode: "one" | "csv" | null;
  onClose: () => void;
  onMode: (m: "one" | "csv") => void;
  meta: Meta | null;
  params: ScenarioParams;
  farmName: string;
  result: ScenarioResult | null;
  groups: GroupsResult | null;
  onAdded: () => void;
  onOpen: (id: string) => void;
  onPitch: (t: PitchTarget) => void;
  onViewPipeline: () => void;
}

export default function AddSociety(p: Props) {
  // The id of the society just added; the panel then shows where it landed in the plan.
  const [addedId, setAddedId] = useState<string | null>(null);
  const close = () => {
    p.onClose();
    setAddedId(null);
  };
  return (
    <Panel open={p.mode !== null} onClose={close} width={920}
      title={addedId ? "Added to your pipeline" : "Add a society"}
      description={addedId ? undefined : "Scored live by the model at your farm's distance and price."}
      badge={addedId ? undefined : (
        <Segmented size="sm" value={p.mode ?? "one"} onChange={p.onMode}
          options={[{ value: "one", label: "One society" }, { value: "csv", label: "Import a list" }]} />
      )}>
      {addedId ? (
        <Added id={addedId} {...p} onAnother={() => setAddedId(null)} />
      ) : p.mode === "csv" ? (
        <ImportCsv meta={p.meta} onDone={() => { p.onAdded(); p.onViewPipeline(); }} />
      ) : (
        <OneSociety {...p} onSaved={(id) => { setAddedId(id); p.onAdded(); }} />
      )}
    </Panel>
  );
}

function OneSociety({ meta, params, farmName, onSaved }: Props & { onSaved: (id: string) => void }) {
  const [form, setForm] = useState<NewSociety>(blank);
  const [preview, setPreview] = useState<{ key: string; data: Preview } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<NewSociety>) => setForm((f) => ({ ...f, ...patch }));

  // Everything that changes the score; the name and contact don't, so typing them doesn't re-score.
  const key = JSON.stringify([params, form.id, form.city, form.current_provider, form.num_flats,
    form.avg_monthly_consumption_kwh, form.current_tariff_rs_per_unit, form.building_age_years]);

  useEffect(() => {
    if (!valid(form)) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      previewSociety({ ...form, name: form.name || "Preview" }, params, ctrl.signal)
        .then((data) => { setPreview({ key, data }); setProblem(null); })
        .catch((e: Error) => { if (e.name !== "AbortError") setProblem(e.message); });
    }, 180);
    return () => { clearTimeout(timer); ctrl.abort(); };
    // `key` covers every field that changes the score.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const save = async () => {
    setSaving(true);
    try {
      await addSociety({ ...form, name: form.name.trim() });
      onSaved(form.id);
      setForm(blank());
    } catch (e) {
      toast.error("Couldn't add this society", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const live = preview?.data ?? null;
  const bad = issues(form);
  const scoring = valid(form) && preview?.key !== key;

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_380px]">
      <div className="grid content-start gap-x-4 gap-y-3.5 sm:grid-cols-2">
        <Field label="Society name" className="sm:col-span-2">
          <input autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Green Park CHS"
            className={inputClass} />
        </Field>
        <Field label="City">
          <Select value={form.city} options={meta?.cities ?? [form.city]} onChange={(v) => set({ city: v })} />
        </Field>
        <Field label="Electricity company today">
          <Select value={form.current_provider} options={meta?.providers ?? [form.current_provider]}
            onChange={(v) => set({ current_provider: v })} />
        </Field>
        <Field label="Flats" error={bad.num_flats}>
          <NumberInput value={form.num_flats} onChange={(v) => set({ num_flats: v })} />
        </Field>
        <Field label="Electricity used a month" hint="From the society's common and flat bills" error={bad.avg_monthly_consumption_kwh}>
          <NumberInput value={form.avg_monthly_consumption_kwh} step={500} unit="units"
            onChange={(v) => set({ avg_monthly_consumption_kwh: v })} />
        </Field>
        <Field label="Price paid per unit today" error={bad.current_tariff_rs_per_unit}>
          <NumberInput value={form.current_tariff_rs_per_unit} step={0.1} unit="₹"
            onChange={(v) => set({ current_tariff_rs_per_unit: v })} />
        </Field>
        <Field label="Building age" error={bad.building_age_years}>
          <NumberInput value={form.building_age_years} unit="years" onChange={(v) => set({ building_age_years: v })} />
        </Field>
        <Field label="Contact person (optional)" className="sm:col-span-2">
          <input value={form.contact_name} onChange={(e) => set({ contact_name: e.target.value })}
            placeholder="e.g. Secretary, Mrs. Kulkarni" className={inputClass} />
        </Field>
        <p className="text-[12px] text-muted sm:col-span-2">
          Distance to your farm and your price per unit are worked out from your farm settings
          {farmName ? ` (${farmName}, ₹${params.gen_cost.toFixed(2)} a unit to make, ${params.markup_pct}% margin)` : ""}.
        </p>
      </div>

      <Card className="flex flex-col self-start p-5">
        <div className="flex items-center justify-between text-[12px] text-muted">
          <span className="truncate">{form.name.trim() || "This society"}</span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className={cx("h-1.5 w-1.5 rounded-full", scoring ? "animate-pulse bg-sun" : "bg-good")} />
            {scoring ? "Scoring…" : live ? `Scored in ${live.latency_ms} ms` : ""}
          </span>
        </div>
        {!valid(form) ? (
          <p className="mt-4 text-[13px] text-muted">Fix the fields marked in red to see a score.</p>
        ) : !live ? (
          <div className="mt-4 h-[300px] animate-pulse rounded-xl bg-subtle" />
        ) : (
          <div className={cx("transition-opacity duration-150", scoring && "opacity-60")}>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="text-[52px] leading-none font-semibold tracking-tight" style={{ color: bandColor(live.prob) }}>
                <AnimatedNumber value={live.prob} format={pct} duration={450} />
              </span>
              <span className="text-[14px] font-medium">{band(live.prob)} lead</span>
            </div>
            <div className="mt-1 text-[12px] text-muted">chance to sign</div>
            <Meter value={live.prob} color={bandColor(live.prob)} className="mt-3" />

            <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              <div>
                <dt className="text-[12px] text-muted">Saves a month</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{inrShort(live.monthly_savings)}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Per flat</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{inrShort(live.savings_per_flat)}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Your price</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">₹{live.offer.toFixed(2)}/unit</dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">From your farm</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{Math.round(live.distance_km)} km</dd>
              </div>
            </dl>

            {!live.eligible && (
              <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-800">
                Doesn&apos;t qualify for your farm: {live.reason.toLowerCase()}. You can still add it to track it.
              </div>
            )}

            <h4 className="mt-5 mb-2.5 text-[11px] font-semibold tracking-[0.1em] text-faint uppercase">Why this score</h4>
            <Reasons reasons={live.reasons} />
          </div>
        )}
        {problem && <p className="mt-3 text-[12px] text-red-700">{problem}</p>}
        <Button variant="primary" className="mt-5 w-full" disabled={!live || !form.name.trim() || saving || !valid(form)} onClick={save}>
          {saving ? "Adding…" : form.name.trim() ? "Add to pipeline" : "Name the society to add it"}
        </Button>
      </Card>
    </div>
  );
}

/** After adding: where the society landed, once the plan and groups have been rebuilt with it. */
function Added({ id, result, groups, onAnother, onOpen, onPitch, onViewPipeline }: Props & { id: string; onAnother: () => void }) {
  const s = result?.societies.find((x) => x.id === id);
  const group = groups?.groups.find((g) => g.members.some((m) => m.id === id));
  if (!s) {
    return <div className="grid h-60 place-items-center text-[13px] text-muted">Updating your plan with this society…</div>;
  }
  return (
    <div className="animate-fade-up">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-green-50 text-[18px] text-good">✓</span>
        <div>
          <div className="text-[18px] font-semibold tracking-tight">{s.name}</div>
          <div className="text-[13px] text-muted">{s.city} · {s.provider} · {num(s.num_flats)} flats</div>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Outcome label="Chance to sign" value={pct(s.prob)} sub={`${band(s.prob)} lead`} color={bandColor(s.prob)} />
        <Outcome label="Rank among open leads" value={s.eligible ? `#${num(s.rank)}` : "—"}
          sub={s.eligible ? `of ${num(result!.kpis.eligible_count)} that qualify` : s.reason} />
        <Outcome label="Saves a month" value={inrShort(s.monthly_savings)} sub={`${inrShort(s.savings_per_flat)} per flat`} />
      </div>

      <ul className="mt-5 space-y-2 text-[14px]">
        <li className="flex gap-2">
          <span className={s.selected ? "text-good" : "text-faint"}>{s.selected ? "✓" : "–"}</span>
          {s.selected
            ? "It's in your farm plan: one of the societies that together make best use of your farm's output."
            : s.eligible
              ? "Not in your farm plan yet: other societies make better use of the farm right now."
              : "It doesn't qualify for your farm, so it isn't in the plan."}
        </li>
        <li className="flex gap-2">
          <span className={group ? "text-good" : "text-faint"}>{group ? "✓" : "–"}</span>
          {group
            ? <>It joined <b className="font-semibold">pitch group {group.rank} in {group.area}</b> with {group.size - 1} nearby societies.</>
            : groups ? "It isn't in one of the top pitch groups." : "Checking the pitch groups…"}
        </li>
      </ul>

      <div className="mt-7 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => onPitch({ ids: [s.id], title: s.name, subtitle: `${s.city} · ${num(s.num_flats)} flats` })}>
          <Icon.sparkle /> Write a pitch
        </Button>
        {group && (
          <Button onClick={() => onPitch({ ids: group.members.map((m) => m.id), title: `Group ${group.rank} · ${group.area}`,
            subtitle: `${group.size} societies, pitched together` })}>
            Pitch the whole group
          </Button>
        )}
        <Button onClick={() => onOpen(s.id)}>Details</Button>
        <Button variant="ghost" onClick={onAnother}>+ Add another</Button>
        <Button variant="ghost" onClick={onViewPipeline}>Go to pipeline</Button>
      </div>
    </div>
  );
}

function Outcome({ label, value, sub, color }: { label: string; value: string; sub: string; color?: string }) {
  return (
    <div className="rounded-xl bg-subtle px-4 py-3">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1 text-[26px] leading-none font-semibold tracking-tight tabular-nums" style={color ? { color } : undefined}>{value}</div>
      <div className="mt-1.5 truncate text-[12px] text-muted">{sub}</div>
    </div>
  );
}

// ------------------------------------------------------------------ CSV import

// Friendly column names first, then the dataset's own, so both work.
const ALIASES: Record<string, keyof NewSociety> = {
  name: "name", society: "name", society_name: "name",
  city: "city",
  provider: "current_provider", company: "current_provider", current_provider: "current_provider",
  flats: "num_flats", num_flats: "num_flats",
  monthly_units: "avg_monthly_consumption_kwh", monthly_kwh: "avg_monthly_consumption_kwh", units: "avg_monthly_consumption_kwh",
  avg_monthly_consumption_kwh: "avg_monthly_consumption_kwh",
  price: "current_tariff_rs_per_unit", tariff: "current_tariff_rs_per_unit", current_tariff_rs_per_unit: "current_tariff_rs_per_unit",
  age: "building_age_years", building_age: "building_age_years", building_age_years: "building_age_years",
  contact: "contact_name", contact_name: "contact_name", secretary_name: "contact_name",
};
const TEMPLATE = [
  "name,city,provider,flats,monthly_units,price,building_age,contact",
  "Green Park CHS,Pune,MSEDCL,320,68000,11.2,9,Mrs. Kulkarni",
  "Lake View Heights,Thane,Tata Power,180,31000,10.4,22,",
].join("\n");

function ImportCsv({ meta, onDone }: { meta: Meta | null; onDone: () => void }) {
  const [parsed, setParsed] = useState<{ file: string; rows: NewSociety[]; skipped: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const read = async (f: File) => {
    setParsed({ file: f.name, ...parseCsv(await f.text(), meta) });
    if (file.current) file.current.value = "";
  };

  const save = async () => {
    if (!parsed?.rows.length) return;
    setSaving(true);
    try {
      await addSocieties(parsed.rows);
      toast.success(`Added ${num(parsed.rows.length)} societies`, { description: "Scored and placed in your plan." });
      setParsed(null);
      onDone();
    } catch (e) {
      toast.error("Import failed", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "solarleads-societies-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-2xl">
      <p className="text-[14px] text-muted">
        Upload a spreadsheet saved as a CSV file, one society per row. Columns: <b className="font-medium text-ink">name, city,
        provider, flats, monthly_units, price, building_age</b>, and optionally <b className="font-medium text-ink">contact</b>.
      </p>
      <div className="mt-4 flex gap-2">
        <input ref={file} type="file" accept=".csv,text/csv" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); }} />
        <Button variant="primary" onClick={() => file.current?.click()}>Choose CSV file</Button>
        <Button variant="ghost" onClick={downloadTemplate}>Download template</Button>
      </div>

      {parsed && (
        <Card className="mt-6">
          <div className="px-5 pt-4 pb-3">
            <div className="text-[14px] font-semibold">{parsed.file}</div>
            <div className="text-[12px] text-muted">
              {num(parsed.rows.length)} ready to add{parsed.skipped.length ? ` · ${parsed.skipped.length} skipped` : ""}
            </div>
          </div>
          <ul className="border-t border-line">
            {parsed.rows.slice(0, 6).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 border-b border-line/70 px-5 py-2 text-[13px] last:border-0">
                <span className="truncate font-medium">{r.name}</span>
                <span className="shrink-0 text-muted">{r.city} · {num(r.num_flats)} flats · ₹{r.current_tariff_rs_per_unit}/unit</span>
              </li>
            ))}
            {parsed.rows.length > 6 && <li className="px-5 py-2 text-[12px] text-muted">and {num(parsed.rows.length - 6)} more</li>}
          </ul>
          {parsed.skipped.length > 0 && (
            <div className="border-t border-line px-5 py-3 text-[12px] text-muted">
              {parsed.skipped.slice(0, 4).map((s) => <div key={s}>{s}</div>)}
              {parsed.skipped.length > 4 && <div>and {parsed.skipped.length - 4} more</div>}
            </div>
          )}
          <div className="flex justify-end border-t border-line px-5 py-3">
            <Button variant="primary" disabled={!parsed.rows.length || saving} onClick={save}>
              {saving ? "Adding…" : `Add ${num(parsed.rows.length)} societies`}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Rows that can be added, plus a short note for each row that can't. */
function parseCsv(text: string, meta: Meta | null): { rows: NewSociety[]; skipped: string[] } {
  const records = splitCsv(text.trim());
  if (records.length < 2) return { rows: [], skipped: ["The file has no rows under the header."] };
  const header = records[0].map((h) => ALIASES[h.trim().toLowerCase().replace(/\s+/g, "_")]);
  const cities = new Map((meta?.cities ?? []).map((c) => [c.toLowerCase(), c]));
  const providers = new Map((meta?.providers ?? []).map((c) => [c.toLowerCase(), c]));
  const rows: NewSociety[] = [];
  const skipped: string[] = [];
  records.slice(1).forEach((rec, i) => {
    if (rec.every((c) => c.trim() === "")) return;
    const row: Partial<Record<keyof NewSociety, string>> = {};
    header.forEach((k, j) => { if (k && rec[j] !== undefined) row[k] = rec[j].trim(); });
    const line = `Row ${i + 2}${row.name ? ` (${row.name})` : ""}`;
    const city = cities.get((row.city ?? "").toLowerCase());
    const provider = providers.get((row.current_provider ?? "").toLowerCase());
    const n = (k: keyof NewSociety) => Number(row[k]);
    const society: NewSociety = {
      id: newId(),
      name: row.name ?? "",
      city: city ?? "",
      current_provider: provider ?? "",
      num_flats: n("num_flats"),
      avg_monthly_consumption_kwh: n("avg_monthly_consumption_kwh"),
      current_tariff_rs_per_unit: n("current_tariff_rs_per_unit"),
      building_age_years: row.building_age_years ? n("building_age_years") : 20,
      contact_name: row.contact_name ?? "",
    };
    if (!society.name) skipped.push(`${line}: no name`);
    else if (!city) skipped.push(`${line}: city "${row.city ?? ""}" isn't one we cover`);
    else if (!provider) skipped.push(`${line}: unknown electricity company "${row.current_provider ?? ""}"`);
    else {
      const [problem] = Object.entries(issues(society)) as [NumberField, string][];
      if (problem) skipped.push(`${line}: ${FIELD_LABELS[problem[0]].toLowerCase()}: ${problem[1].replace(/^Enter /, "needs ").toLowerCase()}`);
      else rows.push(society);
    }
  });
  return { rows: rows.slice(0, 1000), skipped };
}

function splitCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell);
  out.push(row);
  return out;
}
