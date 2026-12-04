// Chance-to-sign bands. The model separates signers from non-signers only modestly (AUC about 0.61),
// so the client sees a band and a percentage, never a firm "will sign" / "won't sign".
// Thresholds match the pitch groups' risk labels in backend/app/scoring.py.

export type Band = "Strong" | "Possible" | "Long shot";

export const BANDS: Record<Band, { color: string; desc: string }> = {
  Strong: { color: "#16a34a", desc: "60% or higher" },
  Possible: { color: "#d97706", desc: "45% to 60%" },
  "Long shot": { color: "#94a3b8", desc: "below 45%" },
};

export const band = (prob: number): Band => (prob >= 0.6 ? "Strong" : prob >= 0.45 ? "Possible" : "Long shot");

export const bandColor = (prob: number) => BANDS[band(prob)].color;
