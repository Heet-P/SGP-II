/**
 * The pitch's slides as an editable PowerPoint file, built in the browser with pptxgenjs.
 *
 * Same slides as the on-screen deck (PitchDeck.tsx), drawn with native text boxes, shapes and a
 * table so the sales team can change any word before the meeting. pptxgenjs is loaded only when
 * someone downloads, so it adds nothing to the app's first load.
 *
 * Hindi and Marathi use Nirmala UI, which ships with Windows and covers Devanagari, Latin and ₹;
 * every run also carries its language so PowerPoint picks a Devanagari font if Nirmala is missing.
 */

import { LANG, longDate, pages, perUnit, summary } from "@/components/client/PitchDeck";
import { inr } from "@/lib/format";
import type { Pitch } from "@/lib/types";

// Slide size (LAYOUT_WIDE, inches) and the deck's colours, matching globals.css.
const W = 13.333;
const PAD = 0.8;
const CW = W - PAD * 2;
const C = {
  panel: "10141F", panelMuted: "8B93A7", sun: "F5B301", sunSoft: "FFF6D6", sunInk: "8A6400",
  subtle: "F3F3F1", line: "EBEAE6", ink: "111214", muted: "75757D", faint: "A3A3A9", white: "FFFFFF",
};

type Pptx = InstanceType<typeof import("pptxgenjs").default>;
type Slide = ReturnType<Pptx["addSlide"]>;

export async function downloadPptx(p: Pitch, title: string) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.company = p.numbers.company;
  pptx.title = p.headline;

  const L = p.labels;
  const s = summary(p);
  const lead = s.ss[0];
  const font = p.language === "English" ? "Arial" : "Nirmala UI";
  const lang = `${LANG[p.language]}-IN`;
  const text = { fontFace: font, lang, margin: 0, valign: "top" as const };

  // Each entry draws one slide; footers need the total, so slides are drawn after they are all listed.
  const slides: { dark?: boolean; draw: (sl: Slide) => void }[] = [];

  const heading = (sl: Slide, t: string) =>
    sl.addText(t, { ...text, x: PAD, y: 0.67, w: CW, h: 0.6, fontSize: 28, bold: true, color: C.ink });

  const tile = (sl: Slide, x: number, y: number, w: number, h: number, label: string, value: string, accent = false) => {
    sl.addShape("roundRect", { x, y, w, h, rectRadius: 0.16, fill: { color: accent ? C.sunSoft : C.subtle }, line: { type: "none" } });
    sl.addText(label, { ...text, x: x + 0.27, y: y + 0.22, w: w - 0.54, h: 0.3, fontSize: 12.5, color: C.muted });
    sl.addText(value, { ...text, x: x + 0.27, y: y + 0.55, w: w - 0.54, h: 0.6, fontSize: 32, bold: true, color: C.ink });
  };

  // 1. Title
  slides.push({
    dark: true,
    draw: (sl) => {
      sl.addShape("roundRect", { x: PAD, y: 0.67, w: 0.36, h: 0.36, rectRadius: 0.08, fill: { color: C.sun }, line: { type: "none" } });
      sl.addText("☀", { ...text, x: PAD, y: 0.67, w: 0.36, h: 0.36, fontSize: 14, color: C.ink, align: "center", valign: "middle" });
      sl.addText(p.numbers.company, { ...text, x: PAD + 0.5, y: 0.67, w: 8, h: 0.36, fontSize: 15, color: C.white, valign: "middle" });
      sl.addText(`${L.proposal_for} · ${s.ss.map((x) => x.name).join(", ")}`, {
        ...text, x: PAD, y: 2.35, w: CW * 0.85, h: 0.6, fontSize: s.group ? 14 : 17, color: C.sun, valign: "bottom",
      });
      sl.addText(p.headline, { ...text, x: PAD, y: 3.05, w: CW * 0.85, h: 2.5, fontSize: 42, bold: true, color: C.white, fit: "shrink" });
      sl.addText(`${p.numbers.farm} · ${longDate(p)}`, { ...text, x: PAD, y: 6.05, w: CW, h: 0.35, fontSize: 13, color: C.panelMuted });
    },
  });

  // 2. The numbers
  if (!s.group) {
    slides.push({
      draw: (sl) => {
        heading(sl, L.numbers);
        const boxW = 5.2;
        const price = (x: number, label: string, value: string, sub: string, accent: boolean) => {
          sl.addShape("roundRect", { x, y: 1.65, w: boxW, h: 2.05, rectRadius: 0.16, fill: { color: accent ? C.sunSoft : C.subtle }, line: { type: "none" } });
          sl.addText(label, { ...text, x: x + 0.32, y: 1.9, w: boxW - 0.64, h: 0.3, fontSize: 13.5, color: accent ? C.sunInk : C.muted });
          sl.addText(value, { ...text, x: x + 0.32, y: 2.25, w: boxW - 0.64, h: 0.85, fontSize: 54, bold: true, color: C.ink });
          sl.addText(sub, { ...text, x: x + 0.32, y: 3.2, w: boxW - 0.64, h: 0.3, fontSize: 12.5, color: accent ? C.sunInk : C.muted });
        };
        price(PAD, L.price_today, perUnit(lead.price_today), lead.provider, false);
        sl.addText("→", { ...text, x: PAD + boxW, y: 1.65, w: CW - boxW * 2, h: 2.05, fontSize: 30, color: C.faint, align: "center", valign: "middle" });
        price(W - PAD - boxW, L.our_price, perUnit(lead.our_price), p.numbers.company, true);
        const tw = (CW - 0.42) / 3;
        tile(sl, PAD, 3.98, tw, 1.35, L.saves_month, inr(s.month));
        tile(sl, PAD + tw + 0.21, 3.98, tw, 1.35, L.saves_year, inr(s.year));
        tile(sl, PAD + (tw + 0.21) * 2, 3.98, tw, 1.35, L.per_flat, inr(s.perFlat), true);
      },
    });
  } else {
    slides.push({
      draw: (sl) => {
        heading(sl, L.numbers);
        const tw = (CW - 0.21) / 2;
        tile(sl, PAD, 1.65, tw, 1.3, L.societies, String(s.ss.length));
        tile(sl, PAD + tw + 0.21, 1.65, tw, 1.3, L.flats, inr(s.flats).slice(1));
        tile(sl, PAD, 3.16, tw, 1.3, L.saves_month, inr(s.month));
        tile(sl, PAD + tw + 0.21, 3.16, tw, 1.3, L.saves_year, inr(s.year));
        tile(sl, PAD, 4.67, CW, 1.3, L.per_flat, inr(s.perFlat), true);
      },
    });
    // Ten societies per table slide; the total row goes on the last one.
    const chunks = pages(s.ss, () => 1, 10);
    chunks.forEach((chunk, ci) => slides.push({
      draw: (sl) => {
        heading(sl, `${L.societies}${chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ""}`);
        const size = s.ss.length > 6 ? 11.5 : 13.5;
        const rule = { type: "solid" as const, pt: 0.75, color: C.line };
        const none = { type: "none" as const };
        const cell = (t: string, o: { bold?: boolean; muted?: boolean; right?: boolean } = {}) => ({
          text: t,
          options: {
            fontFace: font, lang, fontSize: size, bold: o.bold, color: o.muted ? C.muted : C.ink,
            align: o.right ? ("right" as const) : ("left" as const), border: [none, none, rule, none] as [typeof none, typeof none, typeof rule, typeof none],
          },
        });
        const rows = [
          [cell("", { muted: true }), cell(L.flats, { muted: true, right: true }), cell(L.price_today, { muted: true, right: true }),
            cell(L.our_price, { muted: true, right: true }), cell(L.saves_month, { muted: true, right: true })],
          ...chunk.map((x) => [cell(x.name, { bold: true }), cell(inr(x.flats).slice(1), { right: true }),
            cell(perUnit(x.price_today), { right: true }), cell(perUnit(x.our_price), { right: true }),
            cell(inr(x.saves_per_month), { bold: true, right: true })]),
          ...(ci === chunks.length - 1 ? [[cell(L.together, { bold: true }), cell(inr(s.flats).slice(1), { bold: true, right: true }),
            cell(""), cell(""), cell(inr(s.month), { bold: true, right: true })]] : []),
        ];
        sl.addTable(rows, {
          x: PAD, y: 1.6, w: CW, colW: [CW - 6.4, 1.6, 1.6, 1.6, 1.6], rowH: size > 12 ? 0.42 : 0.36, valign: "middle", margin: [4, 4, 4, 0],
        });
      },
    }));
  }

  // 3. The proposal, continued on a second slide when it is long (same split as the on-screen deck).
  for (const [i, chunk] of pages(p.proposal, (t) => t.length, 780).entries()) {
    slides.push({
      draw: (sl) => {
        heading(sl, `${L.proposal}${i > 0 ? " (2)" : ""}`);
        sl.addText(chunk.map((para, j) => ({ text: para, options: { breakLine: j < chunk.length - 1 } })), {
          ...text, x: PAD, y: 1.6, w: CW, h: 4.95, fontSize: 17, color: C.ink, lineSpacingMultiple: 1.25, paraSpaceAfter: 12, fit: "shrink",
        });
      },
    });
  }

  // 4. How it works
  slides.push({
    draw: (sl) => {
      heading(sl, L.how_it_works);
      const cw = (CW - 0.42) / 3;
      p.offer.slice(0, 3).forEach((t, i) => {
        const x = PAD + i * (cw + 0.21);
        sl.addShape("roundRect", { x, y: 1.65, w: cw, h: 3.7, rectRadius: 0.16, fill: { color: C.subtle }, line: { type: "none" } });
        sl.addShape("ellipse", { x: x + 0.27, y: 1.92, w: 0.42, h: 0.42, fill: { color: C.sun }, line: { type: "none" } });
        sl.addText(String(i + 1), { ...text, x: x + 0.27, y: 1.92, w: 0.42, h: 0.42, fontSize: 15, bold: true, color: C.ink, align: "center", valign: "middle" });
        sl.addText(t, { ...text, x: x + 0.27, y: 2.55, w: cw - 0.54, h: 2.6, fontSize: 15.5, color: C.ink, lineSpacingMultiple: 1.2, fit: "shrink" });
      });
    },
  });

  // 5. Questions the committee may ask
  for (const [i, chunk] of pages(p.objections, (o) => o.question.length + o.answer.length, 820).entries()) {
    slides.push({
      draw: (sl) => {
        heading(sl, `${L.questions}${i > 0 ? " (2)" : ""}`);
        sl.addShape("rect", { x: PAD, y: 1.65, w: 0.05, h: 4.8, fill: { color: C.sun }, line: { type: "none" } });
        sl.addText(chunk.flatMap((o, j) => [
          { text: o.question, options: { bold: true, fontSize: 16, color: C.ink, breakLine: true } },
          { text: o.answer, options: { fontSize: 14, color: "3A3B3F", breakLine: j < chunk.length - 1, paraSpaceAfter: 16 } },
        ]), { ...text, x: PAD + 0.25, y: 1.65, w: CW - 0.25, h: 4.8, lineSpacingMultiple: 1.2, paraSpaceAfter: 4, fit: "shrink" });
      },
    });
  }

  // 6. Thank you, with the WhatsApp follow-up in the speaker notes.
  slides.push({
    dark: true,
    draw: (sl) => {
      sl.addText(L.thank_you, { ...text, x: PAD, y: 2.0, w: CW, h: 0.9, fontSize: 48, bold: true, color: C.white });
      sl.addText(L.closing, { ...text, x: PAD, y: 3.1, w: CW * 0.7, h: 1.4, fontSize: 18, color: "DADCE2", lineSpacingMultiple: 1.3 });
      sl.addText(p.numbers.company, { ...text, x: PAD, y: 4.75, w: CW, h: 0.4, fontSize: 15, bold: true, color: C.sun });
      sl.addText(L.estimate_note, { ...text, x: PAD, y: 6.2, w: CW, h: 0.35, fontSize: 11, color: C.panelMuted });
      sl.addNotes(`WhatsApp message to send after the meeting:\n\n${p.whatsapp}`);
    },
  });

  slides.forEach((def, i) => {
    const sl = pptx.addSlide();
    sl.background = { color: def.dark ? C.panel : C.white };
    sl.addShape("rect", { x: 0, y: 0, w: 1.6, h: 0.08, fill: { color: C.sun }, line: { type: "none" } });
    def.draw(sl);
    sl.addText(`${p.numbers.company} · ${s.group ? lead.city : lead.name} · ${i + 1} / ${slides.length}`, {
      ...text, x: PAD, y: 6.85, w: CW, h: 0.25, fontSize: 10, color: def.dark ? C.panelMuted : C.faint,
    });
  });

  const name = `${s.group ? title : lead.name} - solar proposal slides`.replace(/[\\/:*?"<>|]/g, "-");
  await pptx.writeFile({ fileName: `${name}.pptx` });
}
