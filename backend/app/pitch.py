"""Pitch writer: a tailored proposal for one society or a group, in English, Hindi or Marathi.

Every number in a pitch comes from the scoring pipeline (the scenario's price, savings and the
model's reasons); the language model only words it. It is told to use those facts and nothing
else, so it cannot promise savings, subsidies or deadlines the data does not support.

Any OpenAI-compatible chat API works. Sarvam is the default. Set in backend/.env:
    LLM_API_KEY=sk_...                       (Sarvam API subscription key)
    LLM_BASE_URL=https://api.sarvam.ai/v1    (optional)
    LLM_MODEL=sarvam-105b                    (optional)
Without a key, or if the call fails, a template pitch is built from the same facts.
"""

import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .model import reasons
from .scoring import _SITES_BY_ID, ScenarioParams, all_societies, score

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

# What the offer itself promises. These are product facts, not data: the team must confirm
# each one is true for the real service before showing a pitch to a customer.
OFFER_FACTS = [
    "Electricity comes from our solar farm and reaches the society over the existing electricity grid.",
    "No solar panels go on the society's roof, and nothing changes inside the flats.",
    "The price per unit is fixed in the agreement, and the cost of carrying power from the farm is already included in it.",
]

TONES = {
    "Balanced": "Lead with the savings per flat, then the wider benefits. Warm and confident.",
    "Numbers first": "Committee members are careful with money: lead with clear figures and a simple comparison of today's price and ours. Calm and factual.",
    "Community first": "Lead with what it means for the families: a cleaner, cheaper supply and a society that leads its area. Back every point with the figures.",
}


class PitchRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=40)
    params: ScenarioParams
    language: Literal["English", "Hindi", "Marathi"] = "English"
    tone: Literal["Balanced", "Numbers first", "Community first"] = "Balanced"
    company: str = Field("SolarLeads Energy", max_length=80)


def _load_env():
    """Read KEY=VALUE lines from backend/.env without overriding real environment variables."""
    if not ENV_PATH.exists():
        return
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() and not key.strip().startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def _config() -> dict:
    _load_env()
    return {
        "key": os.getenv("LLM_API_KEY") or os.getenv("SARVAM_API_KEY") or "",
        "base_url": os.getenv("LLM_BASE_URL", "https://api.sarvam.ai/v1").rstrip("/"),
        "model": os.getenv("LLM_MODEL", "sarvam-105b"),
        # Sarvam's reasoning level; set LLM_REASONING_EFFORT= (empty) for APIs that don't accept it.
        "reasoning_effort": os.getenv("LLM_REASONING_EFFORT", "low"),
    }


def status() -> dict:
    c = _config()
    return {"ai": bool(c["key"]), "model": c["model"] if c["key"] else None}


def _rs(v: float) -> str:
    """₹ with Indian digit grouping."""
    digits = f"{abs(round(v)):d}"
    head, tail = digits[:-3], digits[-3:]
    while len(head) > 2:
        tail = f"{head[-2:]},{tail}"
        head = head[:-2]
    return ("-" if v < 0 else "") + "₹" + (f"{head},{tail}" if head else tail)


def _facts(req: PitchRequest) -> dict:
    """The numbers a pitch may use, taken from the scenario's scoring of these societies."""
    base = all_societies()
    rows = score(base[base["society_id"].isin(req.ids)], req.params)
    if rows.empty:
        raise KeyError("None of these societies were found")
    farm = _SITES_BY_ID[req.params.site_id]["name"].replace(" (reference site)", "")
    societies = []
    for _, r in rows.sort_values("monthly_savings_rs", ascending=False).iterrows():
        # The model's reasons that lower the chance are the objections the pitch should answer.
        concerns = [x["text"] for x in reasons(r, top=4) if x["effect"] == "down"]
        societies.append({
            "name": r["society_name"],
            "city": r["city"],
            "provider": r["current_provider"],
            "flats": int(r["num_flats"]),
            "units_per_month": round(float(r["avg_monthly_consumption_kwh"])),
            "price_today": round(float(r["current_tariff_rs_per_unit"]), 2),
            "our_price": round(float(r["solar_offer_rs_per_unit"]), 2),
            "km_from_farm": round(float(r["distance_km"])),
            "saves_per_month": float(r["monthly_savings_rs"]),
            "saves_per_flat_per_month": float(r["savings_per_flat_rs"]),
            "concerns": concerns,
        })
    return {"farm": farm, "company": req.company, "societies": societies}


def _fact_lines(f: dict) -> list[str]:
    """The facts as short sentences: shown to the user and given to the language model."""
    lines = [f"Seller: {f['company']}, solar farm near {f['farm']}."]
    for s in f["societies"]:
        lines.append(
            f"{s['name']} ({s['city']}): {s['flats']} flats, uses {s['units_per_month']:,} units a month, "
            f"pays ₹{s['price_today']:.2f}/unit to {s['provider']} today. Our price: ₹{s['our_price']:.2f}/unit "
            f"({s['km_from_farm']} km from the farm). Saves {_rs(s['saves_per_month'])} a month "
            f"({_rs(s['saves_per_month'] * 12)} a year), about {_rs(s['saves_per_flat_per_month'])} per flat a month.")
    if len(f["societies"]) > 1:
        total = sum(s["saves_per_month"] for s in f["societies"])
        flats = sum(s["flats"] for s in f["societies"])
        lines.append(f"Together: {len(f['societies'])} societies, {flats:,} flats, saving {_rs(total)} a month "
                     f"({_rs(total * 12)} a year).")
    return lines + OFFER_FACTS


def _prompt(req: PitchRequest, f: dict) -> list[dict]:
    group = len(f["societies"]) > 1
    audience = (f"the managing committees of {len(f['societies'])} neighbouring housing societies, pitched together"
                if group else "the managing committee of one housing society")
    concerns = sorted({c for s in f["societies"] for c in s["concerns"]})
    script = "" if req.language == "English" else (
        f" Write everything in {req.language} using Devanagari script, in simple everyday words. "
        "Keep numbers as digits and amounts with ₹.")
    system = (
        f"You write sales pitches for {f['company']}, which sells electricity from its solar farm to housing "
        "societies in Maharashtra. A society's committee decides by vote in its general body meeting, so the pitch "
        "must earn trust.\n"
        "Rules:\n"
        "- Use only the numbers and facts in FACTS. Never invent figures, discounts, subsidies, government schemes, "
        "deadlines, guarantees or legal claims.\n"
        "- Persuade honestly: savings for every family, a cleaner supply, a society that leads its area. "
        "No fear, guilt, pressure or false urgency.\n"
        "- Never mention a chance, probability or score of signing; that is internal.\n"
        "- Plain words a non-expert understands. Say 'units' for kWh.\n"
        f"- Tone: {TONES[req.tone]}{script}\n"
        "Reply with JSON only, in this shape:\n"
        '{"headline": "one line", "proposal": ["3 to 5 short paragraphs for the committee"], '
        '"whatsapp": "a message under 80 words for the residents\' group", '
        '"objections": [{"question": "a worry the committee may raise", "answer": "an honest answer using FACTS"}]}\n'
        "Give 3 objections. Base them on CONCERNS when there are any."
    )
    user = (f"Audience: {audience}.\nFACTS:\n" + "\n".join(f"- {x}" for x in _fact_lines(f))
            + "\nCONCERNS (from our model; answer these without quoting them):\n"
            + ("\n".join(f"- {c}" for c in concerns) or "- none"))
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def _call_llm(messages: list[dict], c: dict) -> dict:
    body = {"model": c["model"], "messages": messages, "temperature": 0.6, "max_tokens": 4000,
            "response_format": {"type": "json_object"}}
    if c["reasoning_effort"]:
        body["reasoning_effort"] = c["reasoning_effort"]
    req = urllib.request.Request(
        f"{c['base_url']}/chat/completions", data=json.dumps(body).encode(), method="POST",
        # Sarvam reads api-subscription-key; other OpenAI-compatible APIs read the bearer token.
        headers={"Content-Type": "application/json", "api-subscription-key": c["key"],
                 "Authorization": f"Bearer {c['key']}"})
    with urllib.request.urlopen(req, timeout=90) as res:
        content = json.load(res)["choices"][0]["message"]["content"] or ""
    # Some models wrap JSON in a code fence.
    content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip())
    out = json.loads(content)
    if not (isinstance(out.get("proposal"), list) and out.get("whatsapp") and isinstance(out.get("objections"), list)):
        raise ValueError("The model's reply was missing parts of the pitch")
    return {
        "headline": str(out.get("headline", "")),
        "proposal": [str(p) for p in out["proposal"]],
        "whatsapp": str(out["whatsapp"]),
        "objections": [{"question": str(o.get("question", "")), "answer": str(o.get("answer", ""))}
                       for o in out["objections"] if isinstance(o, dict)],
    }


def _template(f: dict) -> dict:
    """A plain English pitch built from the same facts, used when no language model is available."""
    ss = f["societies"]
    total = sum(s["saves_per_month"] for s in ss)
    flats = sum(s["flats"] for s in ss)
    per_flat = total / flats if flats else 0
    lead = ss[0]
    if len(ss) == 1:
        headline = f"{lead['name']} could save {_rs(total * 12)} a year on electricity"
        opening = (f"Today {lead['name']} pays ₹{lead['price_today']:.2f} a unit to {lead['provider']}. "
                   f"{f['company']} can supply the same electricity from our solar farm near {f['farm']} "
                   f"at ₹{lead['our_price']:.2f} a unit.")
    else:
        headline = f"{len(ss)} neighbouring societies could save {_rs(total * 12)} a year together"
        opening = (f"We are inviting {len(ss)} societies around {lead['city']} to switch together to electricity "
                   f"from our solar farm near {f['farm']}, at a lower price than they pay today.")
    proposal = [
        opening,
        f"That is about {_rs(total)} a month across {flats:,} flats, or roughly {_rs(per_flat)} for every family, "
        "every month.",
        " ".join(OFFER_FACTS[:2]),
        "We would be glad to present this at your next committee or general body meeting and answer every question.",
    ]
    whatsapp = (f"Dear residents, our society could save about {_rs(per_flat)} per flat every month by buying "
                f"electricity from {f['company']}'s solar farm. No panels on our roof, no change inside our flats. "
                "The committee will discuss it at the next meeting.")
    objections = [
        {"question": "Will the price go up later?", "answer": OFFER_FACTS[2]},
        {"question": "Do we need to install anything?", "answer": OFFER_FACTS[1]},
        {"question": f"The farm is {lead['km_from_farm']} km away. Does that cost us more?",
         "answer": f"The cost of carrying power that far is already inside the ₹{lead['our_price']:.2f} a unit price."},
    ]
    return {"headline": headline, "proposal": proposal, "whatsapp": whatsapp, "objections": objections}


def write_pitch(req: PitchRequest) -> dict:
    f = _facts(req)
    c = _config()
    started = time.perf_counter()
    note = None
    if c["key"]:
        try:
            pitch = _call_llm(_prompt(req, f), c)
            source, model = "ai", c["model"]
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError, json.JSONDecodeError) as e:
            detail = e.read().decode(errors="replace")[:200] if isinstance(e, urllib.error.HTTPError) else str(e)
            pitch, source, model = _template(f), "template", None
            note = f"The AI writer was unavailable ({detail}), so this is the standard template."
    else:
        pitch, source, model = _template(f), "template", None
        note = "No AI key is set, so this is the standard English template. Add LLM_API_KEY to backend/.env."
    if source == "template" and req.language != "English":
        note = (note or "") + f" The template is only in English, not {req.language}."
    return {
        **pitch,
        "source": source,
        "model": model,
        "language": req.language if source == "ai" else "English",
        "tone": req.tone,
        "facts": _fact_lines(f),
        "note": note,
        "seconds": round(time.perf_counter() - started, 1),
    }

