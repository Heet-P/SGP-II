import type { Quadrant } from "./types";

// Keys are the backend's segment names; `label` is what people see.
export const QUADRANTS: Record<Exclude<Quadrant, "Ineligible">, { color: string; label: string; desc: string }> = {
  Prime: { color: "#16a34a", label: "Best bets", desc: "Likely to sign and saves a lot. Pitch first." },
  Nurture: { color: "#f59e0b", label: "Worth a push", desc: "Saves a lot, but less likely to sign. Worth the effort." },
  "Easy win": { color: "#2563eb", label: "Easy wins", desc: "Likely to sign, smaller savings. Good to fill the farm." },
  Deprioritise: { color: "#94a3b8", label: "Low priority", desc: "Less likely to sign and saves less. Skip for now." },
};

export const INELIGIBLE_COLOR = "#dc2626";

export const quadrantColor = (q: Quadrant) => (q === "Ineligible" ? INELIGIBLE_COLOR : QUADRANTS[q].color);

export const quadrantLabel = (q: Quadrant) => (q === "Ineligible" ? "Doesn't qualify" : QUADRANTS[q].label);
