"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import Panel, { Chip } from "@/components/client/Panel";
import { PitchExports } from "@/components/client/PitchDeck";
import { Button, cx, Icon, Segmented } from "@/components/ui";
import { writePitch } from "@/lib/api";
import type { Language, Pitch, ScenarioParams, Tone } from "@/lib/types";

export interface PitchTarget {
  ids: string[];
  title: string;
  subtitle: string;
}

const LANGUAGES: { value: Language; label: string; lang: string }[] = [
  { value: "English", label: "English", lang: "en" },
  { value: "Hindi", label: "हिंदी", lang: "hi" },
  { value: "Marathi", label: "मराठी", lang: "mr" },
];
const TONES: { value: Tone; label: string; desc: string }[] = [
  { value: "Balanced", label: "Balanced", desc: "Savings per family first, then the wider benefits." },
  { value: "Numbers first", label: "Numbers first", desc: "For careful committees: clear figures, calm and factual." },
  { value: "Community first", label: "Community first", desc: "What it means for the families, backed by the figures." },
];
type Part = "proposal" | "whatsapp" | "objections";

/** Writes a pitch for one society or a group: a committee proposal, a WhatsApp message and objection answers. */
export default function PitchStudio({ target, onClose, onPresent, params, company, ai }: {
  target: PitchTarget | null;
  onClose: () => void;
  /** Show the pitch as full-screen slides. */
  onPresent: (pitch: Pitch, title: string) => void;
  params: ScenarioParams;
  company: string;
  ai: { ai: boolean; model: string | null } | null;
}) {
  const [shown, setShown] = useState<PitchTarget | null>(target);
  const [language, setLanguage] = useState<Language>("English");
  const [tone, setTone] = useState<Tone>("Balanced");
  const [part, setPart] = useState<Part>("proposal");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; pitch?: Pitch; error?: string } | null>(null);
  if (target && target !== shown) setShown(target);

  // A pitch is written as soon as the panel opens, and again whenever the language or tone changes.
  const key = target ? JSON.stringify([target.ids, params, language, tone, company, attempt]) : "";
  useEffect(() => {
    // Coming back from the slides reopens the panel with the same inputs: keep that pitch.
    if (!target || state?.key === key) return;
    const ctrl = new AbortController();
    writePitch({ ids: target.ids, params, language, tone, company }, ctrl.signal)
      .then((pitch) => setState({ key, pitch }))
      .catch((e: Error) => { if (e.name !== "AbortError") setState({ key, error: e.message }); });
    return () => ctrl.abort();
    // `key` covers every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const writing = Boolean(target) && state?.key !== key;
  const pitch = !writing ? state?.pitch : undefined;
  const lang = LANGUAGES.find((l) => l.value === (pitch?.language ?? language))!.lang;

  const text = (p: Pitch, which: Part) =>
    which === "proposal" ? [p.headline, ...p.proposal].join("\n\n")
      : which === "whatsapp" ? p.whatsapp
        : p.objections.map((o) => `${o.question}\n${o.answer}`).join("\n\n");

  const copy = async () => {
    if (!pitch) return;
    await navigator.clipboard.writeText(text(pitch, part)).catch(() => {});
    toast.success("Copied", { description: shown?.title });
  };

  return (
    <Panel open={target !== null} onClose={onClose} width={680}
      title={shown ? `Pitch for ${shown.title}` : ""}
      description={shown?.subtitle}
      badge={<AiBadge ai={ai} pitch={pitch} />}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={writing} onClick={() => setAttempt((n) => n + 1)}>
            <Icon.restart /> Write again
          </Button>
          <div className="flex items-center gap-2">
            <PitchExports pitch={pitch} title={shown?.title ?? ""} onPresent={() => pitch && onPresent(pitch, shown?.title ?? "")} />
            <Button variant="primary" size="sm" disabled={!pitch} onClick={copy}><Icon.copy /> Copy this part</Button>
          </div>
        </>
      }>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <div className="mb-1.5 text-[12px] text-muted">Language</div>
          <Segmented size="sm" value={language} onChange={setLanguage} options={LANGUAGES} />
        </div>
        <div>
          <div className="mb-1.5 text-[12px] text-muted">Tone</div>
          <Segmented size="sm" value={tone} onChange={setTone} options={TONES} />
        </div>
      </div>
      <p className="mt-2 text-[12px] text-muted">{TONES.find((t) => t.value === tone)!.desc}</p>

      <div className="mt-5 rounded-2xl border border-line">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <Segmented size="sm" value={part} onChange={setPart} options={[
            { value: "proposal", label: "Committee proposal" },
            { value: "whatsapp", label: "WhatsApp message" },
            { value: "objections", label: "Answers to worries" },
          ]} />
          {pitch && <span className="text-[11px] text-faint tabular-nums">{pitch.source === "ai" ? `${pitch.seconds} s` : "template"}</span>}
        </div>

        <div lang={lang} className="min-h-[300px] px-5 py-5">
          {writing ? (
            <Writing language={language} ai={ai?.ai ?? false} />
          ) : state?.error ? (
            <p className="text-[13px] text-red-700">Couldn&apos;t write the pitch: {state.error}</p>
          ) : pitch && (
            <div className="animate-fade-up">
              {part === "proposal" && (
                <>
                  <h3 className="text-[19px] leading-snug font-semibold tracking-tight">{pitch.headline}</h3>
                  <div className="mt-3 space-y-3 text-[14px] leading-relaxed">
                    {pitch.proposal.map((para, i) => <p key={i}>{para}</p>)}
                  </div>
                </>
              )}
              {part === "whatsapp" && (
                <div className="max-w-md rounded-2xl rounded-tl-sm bg-[#e7fbe3] px-4 py-3 text-[14px] leading-relaxed whitespace-pre-line">
                  {pitch.whatsapp}
                </div>
              )}
              {part === "objections" && (
                <dl className="space-y-4">
                  {pitch.objections.map((o, i) => (
                    <div key={i}>
                      <dt className="text-[14px] font-semibold">{o.question}</dt>
                      <dd className="mt-1 text-[14px] leading-relaxed text-ink/85">{o.answer}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </div>
      </div>

      {pitch?.note && <p className="mt-3 rounded-lg bg-sun-soft px-3 py-2 text-[12px] text-sun-ink">{pitch.note}</p>}

      {pitch && (
        <details className="group mt-5">
          <summary className="cursor-pointer text-[12px] font-medium text-muted transition-colors select-none hover:text-ink">
            Numbers this pitch is allowed to use
          </summary>
          <p className="mt-2 text-[12px] text-muted">
            Every figure comes from your farm settings and the model. The writer is told to use these and nothing else.
            The last three lines are promises about the service: check they are true for your offer before sending.
          </p>
          <ul className="mt-2 space-y-1.5">
            {/* The backend appends its three OFFER_FACTS last (backend/app/pitch.py). */}
            {pitch.facts.map((f, i) => (
              <li key={i} className={cx("rounded-lg px-3 py-2 text-[12px] leading-relaxed",
                i >= pitch.facts.length - 3 ? "bg-sun-soft/60" : "bg-subtle")}>{f}</li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

function AiBadge({ ai, pitch }: { ai: { ai: boolean; model: string | null } | null; pitch?: Pitch }) {
  if (pitch?.source === "template" || (ai && !ai.ai)) return <Chip color="#94a3b8">Standard template · AI writer not connected</Chip>;
  return <Chip color="#f5b301">Written by AI · {pitch?.model ?? ai?.model ?? "Sarvam"}</Chip>;
}

function Writing({ language, ai }: { language: Language; ai: boolean }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sun" />
        {ai ? `Writing in ${language} from your numbers…` : "Building the pitch…"}
      </div>
      <div className="mt-4 space-y-2.5">
        {[92, 100, 84, 96, 70].map((w, i) => (
          <div key={i} className="h-3 animate-pulse rounded bg-subtle" style={{ width: `${w}%`, animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
    </div>
  );
}
