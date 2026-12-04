"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Button, cx, Icon } from "@/components/ui";
import { inr } from "@/lib/format";
import type { Language, Pitch } from "@/lib/types";

/**
 * A written pitch as something to show or send:
 *  - PitchDeck: full-screen slides to present in the committee meeting (arrow keys, F for full screen).
 *  - PrintPitch: the browser's print dialog with either an A4 report or the slides, saved as a PDF.
 *  - savePptx: the same slides as an editable PowerPoint file (pitchPptx.ts).
 * Everything comes from the pitch: its text (already in the chosen language) and its numbers.
 */

export const LANG: Record<Language, string> = { English: "en", Hindi: "hi", Marathi: "mr" };

export const perUnit = (v: number) => `₹${v.toFixed(2)}`;

export function summary(p: Pitch) {
  const ss = p.numbers.societies;
  const flats = ss.reduce((a, s) => a + s.flats, 0);
  const month = ss.reduce((a, s) => a + s.saves_per_month, 0);
  return { ss, flats, month, year: month * 12, perFlat: flats ? month / flats : 0, group: ss.length > 1 };
}

export function longDate(p: Pitch) {
  return new Date(`${p.numbers.date}T00:00:00`).toLocaleDateString(`${LANG[p.language]}-IN`,
    { day: "numeric", month: "long", year: "numeric" });
}

/** Paragraphs split into runs of at most `max` characters, so long text continues on the next slide. */
export function pages<T>(items: T[], size: (t: T) => number, max: number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let len = 0;
  for (const it of items) {
    if (cur.length && len + size(it) > max) { out.push(cur); cur = []; len = 0; }
    cur.push(it);
    len += size(it);
  }
  if (cur.length) out.push(cur);
  return out;
}

// ------------------------------------------------------------------ slides

/** A 16:9 slide. Sizes are in container units (1cqw = 1% of the slide's width), so it scales to any screen or page. */
function Slide({ dark, children, footer }: { dark?: boolean; children: React.ReactNode; footer: string }) {
  return (
    <div className={cx("relative aspect-[16/9] w-full overflow-hidden [container-type:inline-size]",
      dark ? "bg-panel text-white" : "bg-white text-ink")}>
      <div className="absolute top-0 left-0 h-[0.6cqw] w-[12cqw] bg-sun" />
      <div className="flex h-full flex-col px-[6cqw] pt-[5cqw] pb-[3.2cqw]">
        <div className="min-h-0 flex-1">{children}</div>
        <div className={cx("text-[1.05cqw]", dark ? "text-panel-muted" : "text-faint")}>{footer}</div>
      </div>
    </div>
  );
}

function SlideTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-[3cqw] text-[2.9cqw] leading-tight font-semibold tracking-tight">{children}</h2>;
}

function Tile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={cx("rounded-[1.2cqw] px-[2cqw] py-[1.8cqw]", accent ? "bg-sun-soft" : "bg-subtle")}>
      <div className="text-[1.3cqw] text-muted">{label}</div>
      <div className="mt-[0.6cqw] text-[3.4cqw] leading-none font-semibold tracking-tight tabular-nums">{value}</div>
    </div>
  );
}

function buildSlides(p: Pitch): React.ReactNode[] {
  const L = p.labels;
  const s = summary(p);
  const lead = s.ss[0];
  const names = s.ss.map((x) => x.name).join(", ");
  const slides: { node: (footer: string) => React.ReactNode }[] = [];

  slides.push({
    node: (footer) => (
      <Slide dark footer={footer}>
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-[1cqw] text-[1.5cqw] font-medium">
            <span className="grid h-[2.6cqw] w-[2.6cqw] place-items-center rounded-[0.6cqw] bg-sun text-[1.4cqw] text-ink">☀</span>
            {p.numbers.company}
          </div>
          <div className="my-auto">
            <div className={cx("text-sun", s.group ? "max-w-[85%] text-[1.5cqw] leading-snug" : "text-[1.8cqw]")}>{L.proposal_for} · {names}</div>
            <h1 className="mt-[1.5cqw] max-w-[82%] text-[4.4cqw] leading-[1.15] font-semibold tracking-tight">{p.headline}</h1>
          </div>
          <div className="text-[1.4cqw] text-panel-muted">{p.numbers.farm} · {longDate(p)}</div>
        </div>
      </Slide>
    ),
  });

  if (!s.group) {
    slides.push({
      node: (footer) => (
        <Slide footer={footer}>
          <SlideTitle>{L.numbers}</SlideTitle>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-[2cqw]">
            <div className="rounded-[1.2cqw] bg-subtle px-[2.4cqw] py-[2cqw]">
              <div className="text-[1.4cqw] text-muted">{L.price_today}</div>
              <div className="mt-[0.6cqw] text-[5.6cqw] leading-none font-semibold tabular-nums">{perUnit(lead.price_today)}</div>
              <div className="mt-[0.8cqw] text-[1.3cqw] text-muted">{lead.provider}</div>
            </div>
            <Icon.arrow className="h-[3cqw] w-[3cqw] text-faint" />
            <div className="rounded-[1.2cqw] bg-sun-soft px-[2.4cqw] py-[2cqw]">
              <div className="text-[1.4cqw] text-sun-ink">{L.our_price}</div>
              <div className="mt-[0.6cqw] text-[5.6cqw] leading-none font-semibold tabular-nums">{perUnit(lead.our_price)}</div>
              <div className="mt-[0.8cqw] text-[1.3cqw] text-sun-ink">{p.numbers.company}</div>
            </div>
          </div>
          <div className="mt-[2.4cqw] grid grid-cols-3 gap-[1.6cqw]">
            <Tile label={L.saves_month} value={inr(s.month)} />
            <Tile label={L.saves_year} value={inr(s.year)} />
            <Tile label={L.per_flat} value={inr(s.perFlat)} accent />
          </div>
        </Slide>
      ),
    });
  } else {
    slides.push({
      node: (footer) => (
        <Slide footer={footer}>
          <SlideTitle>{L.numbers}</SlideTitle>
          <div className="grid grid-cols-2 gap-[1.6cqw]">
            <Tile label={L.societies} value={String(s.ss.length)} />
            <Tile label={L.flats} value={inr(s.flats).slice(1)} />
            <Tile label={L.saves_month} value={inr(s.month)} />
            <Tile label={L.saves_year} value={inr(s.year)} />
          </div>
          <div className="mt-[1.6cqw]"><Tile label={L.per_flat} value={inr(s.perFlat)} accent /></div>
        </Slide>
      ),
    });
    const small = s.ss.length > 6;
    slides.push({
      node: (footer) => (
        <Slide footer={footer}>
          <SlideTitle>{L.societies}</SlideTitle>
          <table className={cx("w-full tabular-nums", small ? "text-[1.15cqw]" : "text-[1.4cqw]")}>
            <thead className="text-left text-muted">
              <tr className="border-b border-line">
                <th className="py-[0.7cqw] font-medium" />
                <th className="py-[0.7cqw] text-right font-medium">{L.flats}</th>
                <th className="py-[0.7cqw] text-right font-medium">{L.price_today}</th>
                <th className="py-[0.7cqw] text-right font-medium">{L.our_price}</th>
                <th className="py-[0.7cqw] text-right font-medium">{L.saves_month}</th>
              </tr>
            </thead>
            <tbody>
              {s.ss.map((x) => (
                <tr key={x.name} className="border-b border-line/70">
                  <td className={cx("font-medium", small ? "py-[0.55cqw]" : "py-[0.8cqw]")}>{x.name}</td>
                  <td className="text-right">{inr(x.flats).slice(1)}</td>
                  <td className="text-right">{perUnit(x.price_today)}</td>
                  <td className="text-right">{perUnit(x.our_price)}</td>
                  <td className="text-right font-medium">{inr(x.saves_per_month)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-[0.8cqw]">{L.together}</td>
                <td className="text-right">{inr(s.flats).slice(1)}</td>
                <td /><td />
                <td className="text-right">{inr(s.month)}</td>
              </tr>
            </tbody>
          </table>
        </Slide>
      ),
    });
  }

  for (const [i, chunk] of pages(p.proposal, (t) => t.length, 780).entries()) {
    slides.push({
      node: (footer) => (
        <Slide footer={footer}>
          <SlideTitle>{L.proposal}{i > 0 ? " (2)" : ""}</SlideTitle>
          <div className="space-y-[1.4cqw] text-[1.75cqw] leading-[1.5]">
            {chunk.map((para, j) => <p key={j}>{para}</p>)}
          </div>
        </Slide>
      ),
    });
  }

  slides.push({
    node: (footer) => (
      <Slide footer={footer}>
        <SlideTitle>{L.how_it_works}</SlideTitle>
        <div className="grid grid-cols-3 gap-[1.6cqw]">
          {p.offer.map((t, i) => (
            <div key={i} className="rounded-[1.2cqw] bg-subtle px-[2cqw] py-[2cqw]">
              <div className="grid h-[3cqw] w-[3cqw] place-items-center rounded-full bg-sun text-[1.5cqw] font-semibold">{i + 1}</div>
              <p className="mt-[1.4cqw] text-[1.6cqw] leading-[1.45]">{t}</p>
            </div>
          ))}
        </div>
      </Slide>
    ),
  });

  for (const [i, chunk] of pages(p.objections, (o) => o.question.length + o.answer.length, 820).entries()) {
    slides.push({
      node: (footer) => (
        <Slide footer={footer}>
          <SlideTitle>{L.questions}{i > 0 ? " (2)" : ""}</SlideTitle>
          <dl className="space-y-[1.8cqw]">
            {chunk.map((o, j) => (
              <div key={j} className="border-l-[0.35cqw] border-sun pl-[1.6cqw]">
                <dt className="text-[1.65cqw] font-semibold">{o.question}</dt>
                <dd className="mt-[0.5cqw] text-[1.45cqw] leading-[1.45] text-ink/80">{o.answer}</dd>
              </div>
            ))}
          </dl>
        </Slide>
      ),
    });
  }

  slides.push({
    node: (footer) => (
      <Slide dark footer={footer}>
        <div className="flex h-full flex-col justify-center">
          <div className="text-[5cqw] font-semibold tracking-tight">{L.thank_you}</div>
          <p className="mt-[2cqw] max-w-[70%] text-[1.9cqw] leading-[1.45] text-white/85">{L.closing}</p>
          <div className="mt-[4cqw] text-[1.6cqw] font-medium text-sun">{p.numbers.company}</div>
          <p className="mt-auto text-[1.15cqw] text-panel-muted">{L.estimate_note}</p>
        </div>
      </Slide>
    ),
  });

  return slides.map((sl, i) => sl.node(`${p.numbers.company} · ${s.group ? lead.city : lead.name} · ${i + 1} / ${slides.length}`));
}

/** Full-screen presenter: ←/→ or space to move, F for full screen, Esc to leave. */
export function PitchDeck({ pitch, title, onClose }: { pitch: Pitch; title: string; onClose: () => void }) {
  const slides = buildSlides(pitch);
  const [index, setIndex] = useState(0);
  const [printing, setPrinting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const go = useCallback((d: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + d))), [slides.length]);

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else root.current?.requestFullscreen().catch(() => {});
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); go(1); }
      else if (["ArrowLeft", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); go(-1); }
      else if (e.key === "Home") setIndex(0);
      else if (e.key === "End") setIndex(slides.length - 1);
      else if (e.key === "f" || e.key === "F") fullscreen();
      // In full screen the browser uses the first Esc to leave it.
      else if (e.key === "Escape" && !document.fullscreenElement) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose, slides.length]);

  return createPortal(
    <div ref={root} lang={LANG[pitch.language]} className="fixed inset-0 z-[100] flex flex-col bg-[#0b0d12]">
      <div className="flex min-h-0 flex-1 items-center justify-center p-6" onClick={() => go(1)}>
        {/* The slide fits whichever is tighter: the width, or the height at 16:9. */}
        <div className="w-[min(100%,calc((100vh-110px)*16/9))] shadow-2xl">{slides[index]}</div>
      </div>
      <div className="flex items-center justify-between gap-3 px-5 pb-4 text-[13px] text-panel-muted">
        <div className="flex items-center gap-1">
          <DeckButton onClick={() => go(-1)} disabled={index === 0} label="Previous slide">←</DeckButton>
          <span className="w-16 text-center tabular-nums">{index + 1} / {slides.length}</span>
          <DeckButton onClick={() => go(1)} disabled={index === slides.length - 1} label="Next slide">→</DeckButton>
        </div>
        <div className="flex gap-0.5">
          {slides.map((_, i) => (
            <button key={i} aria-label={`Slide ${i + 1}`} onClick={() => setIndex(i)}
              className={cx("h-1.5 rounded-full transition-all", i === index ? "w-6 bg-sun" : "w-1.5 bg-panel-line hover:bg-panel-muted")} />
          ))}
        </div>
        <div className="flex items-center gap-1">
          <DeckButton onClick={() => setPrinting(true)} label="Save the slides as a PDF">Slides PDF</DeckButton>
          <DeckButton onClick={() => savePptx(pitch, title)} label="Download as an editable PowerPoint file">PowerPoint</DeckButton>
          <DeckButton onClick={fullscreen} label="Full screen (F)">Full screen</DeckButton>
          <DeckButton onClick={onClose} label="Close (Esc)"><Icon.close /></DeckButton>
        </div>
      </div>
      {printing && <PrintPitch pitch={pitch} title={title} kind="slides" onDone={() => setPrinting(false)} />}
    </div>,
    document.body,
  );
}

function DeckButton({ onClick, disabled, label, children }: {
  onClick: () => void; disabled?: boolean; label: string; children: React.ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label}
      className="flex h-8 min-w-8 items-center justify-center rounded-lg px-2.5 text-[13px] text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30">
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ PowerPoint

/** Builds and downloads the .pptx; the builder and pptxgenjs load only on first use. */
function savePptx(pitch: Pitch, title: string) {
  const done = toast.loading("Making the PowerPoint…");
  import("@/components/client/pitchPptx")
    .then((m) => m.downloadPptx(pitch, title))
    .then(() => toast.success("PowerPoint downloaded", { id: done, description: "Edit it in PowerPoint, Keynote or Google Slides." }))
    .catch((e: Error) => toast.error("Couldn't make the PowerPoint", { id: done, description: e.message }));
}

// ------------------------------------------------------------------ PDF (print)

/**
 * Opens the print dialog with just this pitch on the page; choose "Save as PDF" to get a file.
 * The browser lays out the Devanagari text, so Hindi and Marathi come out right without a PDF library.
 */
export function PrintPitch({ pitch, title, kind, onDone }: {
  pitch: Pitch; title: string; kind: "report" | "slides"; onDone: () => void;
}) {
  useEffect(() => {
    const before = document.title;
    // The browser suggests the page title as the PDF's file name.
    const s = summary(pitch);
    document.title = `${s.group ? title : s.ss[0].name} - ${kind === "slides" ? "solar proposal slides" : "solar proposal"}`;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      document.title = before;
      onDone();
    };
    window.addEventListener("afterprint", finish);
    // Wait for the Devanagari font, then a frame so the print area is laid out.
    document.fonts.ready.then(() => requestAnimationFrame(() => { window.print(); setTimeout(finish, 500); }));
    return () => {
      window.removeEventListener("afterprint", finish);
      document.title = before;
    };
    // Print once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div className="print-area" lang={LANG[pitch.language]}>
      {kind === "slides" ? (
        <>
          <style>{"@page { size: 297mm 167.06mm; margin: 0; }"}</style>
          {buildSlides(pitch).map((slide, i) => (
            <div key={i} style={{ width: "297mm", breakAfter: "page" }}>{slide}</div>
          ))}
        </>
      ) : (
        <>
          <style>{"@page { size: A4 portrait; margin: 16mm 16mm 18mm; }"}</style>
          <Report pitch={pitch} />
        </>
      )}
    </div>,
    document.body,
  );
}

/** The A4 report: a short proposal document to attach to a WhatsApp message or email. */
function Report({ pitch: p }: { pitch: Pitch }) {
  const L = p.labels;
  const s = summary(p);
  const lead = s.ss[0];
  return (
    <article className="text-[10.5pt] leading-[1.55] text-ink">
      <header className="flex items-center justify-between border-b-2 border-sun pb-[3mm]">
        <div className="flex items-center gap-[2mm] text-[11pt] font-semibold">
          <span className="grid h-[6mm] w-[6mm] place-items-center rounded-[1.2mm] bg-sun text-[9pt]">☀</span>
          {p.numbers.company}
        </div>
        <div className="text-[9pt] text-muted">{longDate(p)}</div>
      </header>

      <div className="mt-[7mm] text-[10pt] text-sun-ink">{L.proposal_for} · {s.ss.map((x) => x.name).join(", ")}</div>
      <h1 className="mt-[1.5mm] text-[20pt] leading-[1.2] font-semibold tracking-tight">{p.headline}</h1>
      <div className="mt-[1.5mm] text-[9.5pt] text-muted">
        {s.group ? `${s.ss.length} · ${inr(s.flats).slice(1)} ${L.flats}` : `${lead.city} · ${inr(lead.flats).slice(1)} ${L.flats} · ${lead.provider}`}
      </div>

      <section className="mt-[6mm] grid grid-cols-3 gap-[3mm]" style={{ breakInside: "avoid" }}>
        {!s.group && (
          <>
            <ReportTile label={L.price_today} value={`${perUnit(lead.price_today)}`} />
            <ReportTile label={L.our_price} value={`${perUnit(lead.our_price)}`} accent />
            <ReportTile label={L.per_flat} value={inr(s.perFlat)} accent />
          </>
        )}
        <ReportTile label={L.saves_month} value={inr(s.month)} />
        <ReportTile label={L.saves_year} value={inr(s.year)} />
        {s.group && <ReportTile label={L.per_flat} value={inr(s.perFlat)} accent />}
      </section>

      {s.group && (
        <table className="mt-[5mm] w-full text-[9pt] tabular-nums" style={{ breakInside: "avoid" }}>
          <thead className="text-left text-muted">
            <tr className="border-b border-line-strong">
              <th className="py-[1.5mm] font-medium">{L.societies}</th>
              <th className="text-right font-medium">{L.flats}</th>
              <th className="text-right font-medium">{L.price_today}</th>
              <th className="text-right font-medium">{L.our_price}</th>
              <th className="text-right font-medium">{L.saves_month}</th>
            </tr>
          </thead>
          <tbody>
            {s.ss.map((x) => (
              <tr key={x.name} className="border-b border-line">
                <td className="py-[1.3mm]">{x.name} <span className="text-muted">· {x.city}</span></td>
                <td className="text-right">{inr(x.flats).slice(1)}</td>
                <td className="text-right">{perUnit(x.price_today)}</td>
                <td className="text-right">{perUnit(x.our_price)}</td>
                <td className="text-right">{inr(x.saves_per_month)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-[1.5mm]">{L.together}</td>
              <td className="text-right">{inr(s.flats).slice(1)}</td>
              <td /><td />
              <td className="text-right">{inr(s.month)}</td>
            </tr>
          </tbody>
        </table>
      )}

      <ReportSection title={L.proposal}>
        <div className="space-y-[2.5mm]">{p.proposal.map((para, i) => <p key={i}>{para}</p>)}</div>
      </ReportSection>

      <ReportSection title={L.how_it_works}>
        <ol className="space-y-[1.5mm]">
          {p.offer.map((t, i) => (
            <li key={i} className="flex gap-[2.5mm]" style={{ breakInside: "avoid" }}>
              <span className="grid h-[5mm] w-[5mm] shrink-0 place-items-center rounded-full bg-sun text-[8pt] font-semibold">{i + 1}</span>
              <span>{t}</span>
            </li>
          ))}
        </ol>
      </ReportSection>

      <ReportSection title={L.questions}>
        <dl className="space-y-[3mm]">
          {p.objections.map((o, i) => (
            <div key={i} style={{ breakInside: "avoid" }}>
              <dt className="font-semibold">{o.question}</dt>
              <dd className="mt-[0.5mm] text-ink/85">{o.answer}</dd>
            </div>
          ))}
        </dl>
      </ReportSection>

      <p className="mt-[7mm] font-medium" style={{ breakInside: "avoid" }}>{L.closing}</p>
      <footer className="mt-[6mm] border-t border-line pt-[2mm] text-[8pt] text-muted">
        {L.estimate_note} · {p.numbers.company}
      </footer>
    </article>
  );
}

function ReportTile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={cx("rounded-[2mm] px-[3.5mm] py-[3mm]", accent ? "bg-sun-soft" : "bg-subtle")}>
      <div className="text-[8.5pt] text-muted">{label}</div>
      <div className="mt-[1mm] text-[15pt] leading-none font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function ReportSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-[7mm]">
      <h2 className="mb-[2.5mm] text-[12pt] font-semibold" style={{ breakAfter: "avoid" }}>{title}</h2>
      {children}
    </section>
  );
}

/** Buttons for the pitch panel's footer. */
export function PitchExports({ pitch, title, onPresent }: { pitch: Pitch | undefined; title: string; onPresent: () => void }) {
  const [printing, setPrinting] = useState(false);
  return (
    <>
      <Button size="sm" disabled={!pitch} onClick={onPresent} title="Show as slides in the meeting">
        <Icon.play /> Present
      </Button>
      <Button size="sm" disabled={!pitch || printing} onClick={() => setPrinting(true)}
        title="A one-page proposal to attach to your message. Choose “Save as PDF” in the print dialog.">
        PDF report
      </Button>
      <Button size="sm" disabled={!pitch} onClick={() => pitch && savePptx(pitch, title)}
        title="The slides as a PowerPoint file your team can edit before the meeting">
        PowerPoint
      </Button>
      {printing && pitch && <PrintPitch pitch={pitch} title={title} kind="report" onDone={() => setPrinting(false)} />}
    </>
  );
}
