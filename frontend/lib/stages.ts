import type { Stage } from "./types";

// One colour per pipeline stage, used everywhere a stage appears. Checked with the dataviz palette
// validator (light surface, adjacent pairs): colour-blind separation passes in this order. Orange and
// aqua are below 3:1 contrast on white, so stages always carry a text label or legend beside the colour.
export const STAGE_COLOR: Record<Stage, string> = {
  New: "#257de0",
  Pitched: "#f47230",
  Signed: "#00b894",
  Lost: "#ec4647",
};
