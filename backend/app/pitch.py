"""Pitch writer: a tailored proposal for one society or a group, in English, Hindi or Marathi.

Every number in a pitch comes from the scoring pipeline (the scenario's price, savings and the
model's reasons); the language model only words it. It is told to use those facts and nothing
else, so it cannot promise savings, subsidies or deadlines the data does not support.

Any OpenAI-compatible chat API works. Sarvam is the default. Set in backend/.env:
    LLM_API_KEY=sk_...                       (Sarvam API subscription key)
    LLM_BASE_URL=https://api.sarvam.ai/v1    (optional)
    LLM_MODEL=sarvam-105b                    (optional)
Without a key, or if the call fails, a template pitch is built from the same facts.

Hindi and Marathi: the pitch is written in English and then translated. Asking sarvam-105b to
write Devanagari directly fails in JSON mode (it returns "..." placeholders) and without JSON mode
it reasons for ~7,000 tokens (40+ s). Sarvam Translate keeps every figure and takes ~1 s a piece.
    LLM_TRANSLATE_URL=https://api.sarvam.ai/translate   (default when LLM_BASE_URL is Sarvam's)
    LLM_TRANSLATE_MODEL=sarvam-translate:v1             (optional)
With another provider and no translate URL, the chat model is asked to write in the language itself.
"""

import json
import os
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .model import reasons
from .scoring import _SITES_BY_ID, ScenarioParams, all_societies, score

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

# What the offer itself promises. These are product facts, not data: the team must confirm
# each one is true for the real service before showing a pitch to a customer.
OFFER_FACTS = [
    "Electricity comes from our solar farm and reaches the housing society over the existing electricity grid.",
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
    base_url = os.getenv("LLM_BASE_URL", "https://api.sarvam.ai/v1").rstrip("/")
    return {
        "key": os.getenv("LLM_API_KEY") or os.getenv("SARVAM_API_KEY") or "",
        "base_url": base_url,
        "model": os.getenv("LLM_MODEL", "sarvam-105b"),
        # Sarvam's reasoning level; set LLM_REASONING_EFFORT= (empty) for APIs that don't accept it.
        "reasoning_effort": os.getenv("LLM_REASONING_EFFORT", "low"),
        "translate_url": os.getenv("LLM_TRANSLATE_URL",
                                   "https://api.sarvam.ai/translate" if "sarvam.ai" in base_url else ""),
        "translate_model": os.getenv("LLM_TRANSLATE_MODEL", "sarvam-translate:v1"),
    }


LANG_CODES = {"Hindi": "hi-IN", "Marathi": "mr-IN"}

# The translator sometimes renders "solar farm" literally, as a solar field, and a housing "society"
# as समाज (society at large; "community" comes out as समुदाय). Use the everyday terms.
GLOSSARY = {
    "Hindi": [("सौर खेत", "सोलर फार्म"), ("समाजों", "सोसाइटियों"), ("समाज", "सोसाइटी")],
    "Marathi": [("सौर शेत", "सोलर फार्म"), ("समाजां", "सोसायट्यां"), ("समाज", "सोसायटी")],
}

# English rewordings sent to the translator, which handles these better. "MSEDCL" came out as
# gibberish in Marathi; "Mahavitaran" (its everyday name) becomes महावितरण. A bare "farm" became a
# field (खेत, शेत); "solar power plant" becomes सौर ऊर्जा संयंत्र / प्रकल्प.
BEFORE_TRANSLATING = [
    (re.compile(r"\bMSEDCL\b"), "Mahavitaran"),
    (re.compile(r"\b(?:solar )?farm\b", re.IGNORECASE), "solar power plant"),
]

# Headings for the slides and the PDF report.
LABELS = {
    "proposal_for": "Solar electricity proposal",
    "numbers": "The numbers",
    "price_today": "Price per unit today",
    "our_price": "Our price per unit",
    "saves_month": "Savings every month",
    "saves_year": "Savings every year",
    "per_flat": "Savings per flat, every month",
    "proposal": "Our proposal",
    "how_it_works": "How it works",
    "questions": "Your questions, answered",
    "societies": "Societies in this proposal",
    "together": "Together",
    "flats": "Flats",
    "thank_you": "Thank you",
    "closing": "We would be glad to present this at your next committee or general body meeting and answer every question.",
    "estimate_note": "All figures are estimates based on the society's current electricity use and price.",
}

# Short headings come out badly from machine translation ("Societies in this proposal" became a
# sentence about communities), so they are written out. Keep them in step with LABELS.
LABELS_TRANSLATED = {
    "Hindi": {
        "proposal_for": "सोलर बिजली प्रस्ताव",
        "numbers": "मुख्य आंकड़े",
        "price_today": "आज की दर (प्रति यूनिट)",
        "our_price": "हमारी दर (प्रति यूनिट)",
        "saves_month": "हर महीने की बचत",
        "saves_year": "हर साल की बचत",
        "per_flat": "हर फ्लैट की मासिक बचत",
        "proposal": "हमारा प्रस्ताव",
        "how_it_works": "यह कैसे काम करता है",
        "questions": "आपके सवाल, हमारे जवाब",
        "societies": "इस प्रस्ताव में शामिल सोसाइटियाँ",
        "together": "कुल",
        "flats": "फ्लैट",
        "thank_you": "धन्यवाद",
        "closing": "हमें आपकी अगली समिति या आम सभा की बैठक में यह प्रस्ताव रखने और हर सवाल का जवाब देने में खुशी होगी।",
        "estimate_note": "सभी आंकड़े सोसाइटी की मौजूदा बिजली खपत और दर पर आधारित अनुमान हैं।",
    },
    "Marathi": {
        "proposal_for": "सोलर वीज प्रस्ताव",
        "numbers": "मुख्य आकडेवारी",
        "price_today": "आजचा दर (प्रति युनिट)",
        "our_price": "आमचा दर (प्रति युनिट)",
        "saves_month": "दरमहा बचत",
        "saves_year": "दरवर्षी बचत",
        "per_flat": "प्रति फ्लॅट मासिक बचत",
        "proposal": "आमचा प्रस्ताव",
        "how_it_works": "हे कसे काम करते",
        "questions": "तुमचे प्रश्न, आमची उत्तरे",
        "societies": "या प्रस्तावातील सोसायट्या",
        "together": "एकूण",
        "flats": "फ्लॅट",
        "thank_you": "धन्यवाद",
        "closing": "तुमच्या पुढील समिती किंवा सर्वसाधारण सभेत हा प्रस्ताव मांडायला आणि प्रत्येक प्रश्नाचे उत्तर द्यायला आम्हाला आनंद होईल.",
        "estimate_note": "सर्व आकडे सोसायटीच्या सध्याच्या वीज वापरावर आणि दरावर आधारित अंदाज आहेत.",
    },
}
assert all(set(t) == set(LABELS) for t in LABELS_TRANSLATED.values()), "LABELS_TRANSLATED is out of step with LABELS"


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


# A worked example shown to the model before the real request. In JSON mode sarvam-105b does no
# reasoning, and with only a description of the keys it often answered with an empty skeleton
# ({"headline": "...", ...}) about half the time; with this example, about 1 time in 8.
EXAMPLE_USER = """Audience: the managing committee of one housing society.
FACTS:
- Seller: Example Solar, solar farm near Nashik.
- Green Park CHS (Nashik): 200 flats, uses 40,000 units a month, pays ₹10.50/unit to MSEDCL today. Our price: ₹4.60/unit (12 km from the farm). Saves ₹2,36,000 a month (₹28,32,000 a year), about ₹1,180 per flat a month.
- Electricity comes from our solar farm and reaches the housing society over the existing electricity grid.
- No solar panels go on the society's roof, and nothing changes inside the flats.
- The price per unit is fixed in the agreement, and the cost of carrying power from the farm is already included in it.
CONCERNS (from our model; answer these without quoting them):
- none"""

EXAMPLE_REPLY = {
    "headline": "Green Park CHS could save about ₹1,180 per flat every month",
    "proposal": [
        "Today Green Park CHS pays ₹10.50 a unit to MSEDCL. Example Solar can supply the same electricity from our "
        "solar farm near Nashik at ₹4.60 a unit.",
        "Across your 200 flats that is about ₹2,36,000 saved every month, or ₹28,32,000 a year. For each family it "
        "means roughly ₹1,180 back in their pocket every month.",
        "Nothing is installed on your roof and nothing changes inside the flats. The power reaches you over the "
        "existing electricity grid.",
        "The price per unit is fixed in the agreement, with the cost of carrying the power from the farm already "
        "included. We would be glad to explain it at your next committee meeting.",
    ],
    "whatsapp": "Dear residents, our society could save about ₹1,180 per flat every month by buying electricity from "
                "Example Solar's farm near Nashik at ₹4.60 a unit instead of ₹10.50. No panels on our roof, no change "
                "inside our flats. The committee will discuss it at the next meeting.",
    "objections": [
        {"question": "Will the price go up later?",
         "answer": "No. The price per unit is fixed in the agreement, and the cost of carrying power from the farm is "
                   "already included in it."},
        {"question": "Do we need to install anything?",
         "answer": "No solar panels go on the society's roof, and nothing changes inside the flats."},
        {"question": "How does the power reach us from 12 km away?",
         "answer": "It travels over the existing electricity grid, and that cost is already inside the ₹4.60 a unit price."},
    ],
}


def _prompt(req: PitchRequest, f: dict, language: str = "English") -> list[dict]:
    group = len(f["societies"]) > 1
    audience = (f"the managing committees of {len(f['societies'])} neighbouring housing societies, pitched together"
                if group else "the managing committee of one housing society")
    concerns = sorted({c for s in f["societies"] for c in s["concerns"]})
    script = "" if language == "English" else (
        f" Write everything in {language} using Devanagari script, in simple everyday words. "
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
        "Reply with JSON only, with these keys:\n"
        "- headline: one line.\n"
        "- proposal: a list of 3 to 5 paragraphs for the committee, each 2 to 4 full sentences.\n"
        "- whatsapp: a message under 80 words for the residents' group.\n"
        "- objections: a list of 3 objects, each with question (a worry the committee may raise) and answer "
        "(an honest answer using FACTS). Base them on CONCERNS when there are any.\n"
        "Every value must be finished text for the reader. Never use placeholders such as '...' or 'Paragraph 1'."
    )
    user = (f"Audience: {audience}.\nFACTS:\n" + "\n".join(f"- {x}" for x in _fact_lines(f))
            + "\nCONCERNS (from our model; answer these without quoting them):\n"
            + ("\n".join(f"- {c}" for c in concerns) or "- none"))
    # The English example would pull a reply in another language towards English, so it's only used for English.
    shot = [] if language != "English" else [
        {"role": "user", "content": EXAMPLE_USER},
        {"role": "assistant", "content": json.dumps(EXAMPLE_REPLY, ensure_ascii=False)},
    ]
    return [{"role": "system", "content": system}, *shot, {"role": "user", "content": user}]


def _post(url: str, body: dict, key: str, timeout: float) -> dict:
    req = urllib.request.Request(
        url, data=json.dumps(body).encode(), method="POST",
        # Sarvam reads api-subscription-key; other OpenAI-compatible APIs read the bearer token.
        headers={"Content-Type": "application/json", "api-subscription-key": key, "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.load(res)


def _call_llm(messages: list[dict], c: dict, json_mode: bool = True) -> dict:
    # Without JSON mode (a model writing Devanagari itself) the reasoning needs far more room.
    body = {"model": c["model"], "messages": messages, "temperature": 0.6,
            "max_tokens": 4000 if json_mode else 12000}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    if c["reasoning_effort"]:
        body["reasoning_effort"] = c["reasoning_effort"]
    content = _post(f"{c['base_url']}/chat/completions", body, c["key"], timeout=150)["choices"][0]["message"]["content"] or ""
    # Some models wrap JSON in a code fence or put a little text around it.
    content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip())
    start, end = content.find("{"), content.rfind("}")
    out = json.loads(content[start:end + 1] if start >= 0 else content)
    if not (isinstance(out.get("proposal"), list) and out.get("whatsapp") and isinstance(out.get("objections"), list)):
        raise ValueError("The model's reply was missing parts of the pitch")
    # Guard against placeholder replies such as {"headline": "..."} or ["Paragraph1", "Paragraph2"].
    def words(t) -> int:
        return len(str(t).split())
    if (min(map(words, out["proposal"]), default=0) < 8 or words(out["whatsapp"]) < 10
            or not any(isinstance(o, dict) and words(o.get("answer", "")) >= 5 for o in out["objections"])):
        raise ValueError("The model's reply was a placeholder")
    if any(x in json.dumps(out, ensure_ascii=False) for x in ("Green Park", "Example Solar")):
        raise ValueError("The model copied the example")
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


_ERRORS = (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError, TypeError, json.JSONDecodeError)


def _why(e: Exception) -> str:
    return e.read().decode(errors="replace")[:200] if isinstance(e, urllib.error.HTTPError) else str(e)[:200]


def _translate_one(text: str, language: str, c: dict) -> str:
    """One string through Sarvam Translate; long text is sent a few sentences at a time."""
    if not text.strip():
        return text
    for pattern, replacement in BEFORE_TRANSLATING:
        text = pattern.sub(replacement, text)
    chunks, cur = [], ""
    for sentence in re.split(r"(?<=[.!?])\s+", text):
        if cur and len(cur) + len(sentence) > 900:
            chunks.append(cur)
            cur = ""
        cur = f"{cur} {sentence}".strip()
    chunks.append(cur)
    out = []
    for chunk in chunks:
        res = _post(c["translate_url"], {"input": chunk, "source_language_code": "en-IN",
                                         "target_language_code": LANG_CODES[language],
                                         "model": c["translate_model"], "numerals_format": "international"},
                    c["key"], timeout=40)
        out.append(res["translated_text"])
    text = " ".join(out)
    for wrong, right in GLOSSARY.get(language, []):
        text = text.replace(wrong, right)
    return text


def _translate_all(texts: list[str], language: str, c: dict) -> list[str]:
    with ThreadPoolExecutor(max_workers=6) as pool:
        return list(pool.map(lambda t: _translate_one(t, language, c), texts))


@lru_cache(maxsize=8)
def _offer_in(language: str, translate_url: str, translate_model: str, key: str) -> tuple[str, ...]:
    """The offer promises in a language. They never change, so they're translated once per server run."""
    c = {"translate_url": translate_url, "translate_model": translate_model, "key": key}
    return tuple(_translate_all(OFFER_FACTS, language, c))


def _translate_pitch(p: dict, language: str, c: dict) -> dict:
    n = len(p["proposal"])
    texts = [p["headline"], *p["proposal"], p["whatsapp"]]
    for o in p["objections"]:
        texts += [o["question"], o["answer"]]
    t = _translate_all(texts, language, c)
    rest = t[n + 2:]
    return {"headline": t[0], "proposal": t[1:n + 1], "whatsapp": t[n + 1],
            "objections": [{"question": rest[i], "answer": rest[i + 1]} for i in range(0, len(rest), 2)]}


def _numbers(f: dict) -> dict:
    """The figures the slides and report show, in a structured form."""
    keys = ("name", "city", "provider", "flats", "units_per_month", "price_today", "our_price", "km_from_farm",
            "saves_per_month", "saves_per_flat_per_month")
    return {"company": f["company"], "farm": f["farm"], "date": date.today().isoformat(),
            "societies": [{k: s[k] for k in keys} for s in f["societies"]]}


def _write(messages: list[dict], c: dict, json_mode: bool) -> dict:
    """In JSON mode Sarvam sometimes answers with placeholders ("...") in under a second; try again."""
    for attempt in range(4):
        try:
            return _call_llm(messages, c, json_mode)
        except ValueError:
            if attempt == 3:
                raise
    raise AssertionError("unreachable")


def write_pitch(req: PitchRequest) -> dict:
    f = _facts(req)
    c = _config()
    started = time.perf_counter()
    note, language = None, req.language
    translate = language != "English" and bool(c["key"] and c["translate_url"])

    if c["key"]:
        try:
            # With a translator, write in English (fast and reliable) and translate afterwards.
            write_in = "English" if translate else language
            pitch = _write(_prompt(req, f, write_in), c, json_mode=write_in == "English")
            source, model = "ai", c["model"]
        except _ERRORS as e:
            pitch, source, model = _template(f), "template", None
            note = f"The AI writer was unavailable ({_why(e)}), so this is the standard template."
    else:
        pitch, source, model = _template(f), "template", None
        note = "No AI key is set, so this is the standard English template. Add LLM_API_KEY to backend/.env."

    labels, offer = LABELS, OFFER_FACTS
    if translate:
        try:
            pitch = _translate_pitch(pitch, language, c)
            offer = list(_offer_in(language, c["translate_url"], c["translate_model"], c["key"]))
            labels = LABELS_TRANSLATED[language]
        except _ERRORS as e:
            language = "English"
            note = (note + " " if note else "") + f"Translation to {req.language} failed ({_why(e)}), so this is in English."
    elif source == "template" and language != "English":
        language = "English"
        note = (note or "") + f" The template is only in English, not {req.language}."

    return {
        **pitch,
        "source": source,
        "model": model,
        "language": language,
        "translated": translate and language != "English",
        "tone": req.tone,
        "facts": _fact_lines(f),
        "labels": labels,
        "offer": offer,
        "numbers": _numbers(f),
        "note": note,
        "seconds": round(time.perf_counter() - started, 1),
    }

