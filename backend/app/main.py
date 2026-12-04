"""Solar Society Lead Platform API.

Run (from the backend folder):
    uvicorn app.main:app --reload --port 8000 --timeout-graceful-shutdown 1
(The timeout stops a reload from waiting forever on open live-stream connections.)
"""

import asyncio
import os
import time

import pandas as pd
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError

from . import pitch, store
from .model import card, dataset_with_roles, explain, load_dataset, predict, reasons, with_offer
from .scoring import FARM_SITES, ScenarioParams, all_societies, run_groups, run_scenario, score
from .stream import LiveClassifier

app = FastAPI(title="Solar Society Lead Platform API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000").split(","),
    # Also accept any local dev port, since other projects may already be using 3000.
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/farm-sites")
def farm_sites():
    return FARM_SITES


@app.post("/api/scenario")
def scenario(params: ScenarioParams):
    if params.site_id not in {s["id"] for s in FARM_SITES}:
        raise HTTPException(status_code=422, detail=f"Unknown site_id '{params.site_id}'")
    return run_scenario(params)


@app.get("/api/dataset")
def dataset(page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
            q: str = "", outcome: str = "", role: str = ""):
    """The raw dataset, paginated and filterable, for the review screen."""
    df = dataset_with_roles()
    view = df
    if q:
        needle = q.lower()
        view = view[view["society_name"].str.lower().str.contains(needle, regex=False)
                    | view["city"].str.lower().str.contains(needle, regex=False)
                    | view["society_id"].str.lower().str.contains(needle, regex=False)]
    if outcome:
        view = view[view["pitch_outcome"] == outcome]
    if role:
        view = view[view["role"] == role]
    start = (page - 1) * page_size
    return {
        "total": int(len(df)),
        "matching": int(len(view)),
        "page": page,
        "page_size": page_size,
        "columns": list(df.columns),
        "counts": {
            "outcome": df["pitch_outcome"].value_counts().to_dict(),
            "role": df["role"].value_counts().to_dict(),
        },
        "rows": view.iloc[start:start + page_size].to_dict(orient="records"),
    }


@app.get("/api/societies/{society_id}/explain")
def explain_society(society_id: str, distance_km: float | None = Query(None, ge=0),
                    offer: float | None = Query(None, gt=0)):
    """The model's reasoning for one Pending society: per-feature contributions to its score.

    Pass the scenario's distance_km and offer (₹/unit) so the reasoning matches the scenario's score.
    """
    df = all_societies()
    match = df[df["society_id"] == society_id]
    if match.empty:
        raise HTTPException(status_code=404, detail=f"Unknown society '{society_id}'")
    row = match.iloc[[0]]
    if distance_km is not None and offer is not None:
        row = with_offer(row, distance_km, offer)
    elif society_id.startswith("C-"):
        # The client's own societies have no fixed distance or price; they come from the scenario.
        raise HTTPException(status_code=422, detail="Pass distance_km and offer for your own societies")
    contrib = explain(row.iloc[0])
    return {
        "id": society_id,
        "contributions": [{"feature": k, "value": round(v, 3)} for k, v in contrib.items()],
        "strength": contrib.idxmax(),
        "weakness": contrib.idxmin() if contrib.min() < 0 else None,
        "reasons": reasons(row.iloc[0]),
    }


@app.get("/api/model")
def model_card():
    return card()


class SocietyInput(BaseModel):
    name: str | None = None
    district: str
    current_provider: str
    num_flats: int = Field(gt=0)
    avg_monthly_consumption_kwh: float = Field(gt=0)
    current_tariff_rs_per_unit: float = Field(gt=0)
    estimated_solar_tariff_rs_per_unit: float = Field(gt=0)
    distance_to_solar_farm_km: float = Field(ge=0)
    building_age_years: int = Field(ge=0)


def _classify(society: SocietyInput) -> dict:
    row = society.model_dump()
    # Same definition the dataset uses for its estimated savings column.
    row["estimated_monthly_savings_rs"] = ((row["current_tariff_rs_per_unit"] - row["estimated_solar_tariff_rs_per_unit"])
                                           * row["avg_monthly_consumption_kwh"])
    started = time.perf_counter()
    prob = float(predict(pd.DataFrame([row]))[0])
    contrib = explain(row)
    return {
        "name": society.name,
        "prob": round(prob, 4),
        "predicted": "Converted" if prob >= 0.5 else "Rejected",
        "estimated_monthly_savings_rs": round(row["estimated_monthly_savings_rs"]),
        "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        "contributions": [{"feature": k, "value": round(v, 3)} for k, v in contrib.items()],
        "reasons": reasons(row),
    }


@app.post("/api/classify")
def classify(society: SocietyInput):
    """Classify a society that isn't in the dataset, e.g. one typed into the UI."""
    return _classify(society)


class SocietyBatch(BaseModel):
    societies: list[SocietyInput] = Field(max_length=1000)


@app.post("/api/classify/batch")
def classify_batch(batch: SocietyBatch):
    """Classify many societies at once, e.g. from a client's uploaded CSV."""
    return {"results": [_classify(s) for s in batch.societies]}


@app.post("/api/groups")
def groups(params: ScenarioParams, max_groups: int = Query(6, ge=1, le=12)):
    """Groups of nearby societies to pitch together, each sized to fill the farm."""
    if params.site_id not in {s["id"] for s in FARM_SITES}:
        raise HTTPException(status_code=422, detail=f"Unknown site_id '{params.site_id}'")
    return run_groups(params, max_groups)


# ------------------------------------------------------------------ client workspace


def _check_site(params: ScenarioParams):
    if params.site_id not in {s["id"] for s in FARM_SITES}:
        raise HTTPException(status_code=422, detail=f"Unknown site_id '{params.site_id}'")


@app.get("/api/meta")
def meta():
    """Choices for the client's forms, and whether the AI pitch writer is configured."""
    return {"cities": sorted(store.CITY_DISTRICT), "providers": store.PROVIDERS, "stages": store.STAGES,
            "pitch": pitch.status()}


@app.get("/api/insights")
def insights():
    """How past pitches in the dataset turned out: overall and by district and electricity company."""
    df = load_dataset()
    decided = df[df["pitch_outcome"].isin(["Converted", "Rejected"])]

    def rates(col: str) -> list[dict]:
        g = decided.groupby(col)["pitch_outcome"].agg(pitched="size", converted=lambda x: int((x == "Converted").sum()))
        g["rate"] = g["converted"] / g["pitched"]
        return [{"name": k, "pitched": int(r.pitched), "converted": int(r.converted), "rate": round(float(r.rate), 4)}
                for k, r in g.sort_values("rate", ascending=False).iterrows()]

    converted = int((decided["pitch_outcome"] == "Converted").sum())
    y = decided["pitch_outcome"] == "Converted"

    def curve(values: pd.Series, bins: int = 8) -> list[dict]:
        """Sign-up rate across equal-sized groups of past pitches, from the lowest values to the highest."""
        groups = pd.qcut(values, bins, duplicates="drop")
        out = []
        for interval, g in y.groupby(groups, observed=True):
            v = values[g.index]
            out.append({"low": float(v.min()), "high": float(v.max()), "mid": float(v.median()),
                        "pitched": int(len(g)), "converted": int(g.sum()), "rate": round(float(g.mean()), 4)})
        return out

    return {
        "pitched": int(len(decided)),
        "converted": converted,
        "rate": round(converted / len(decided), 4),
        "open": int((df["pitch_outcome"] == "Pending").sum()),
        "by_district": rates("district"),
        "by_provider": rates("current_provider"),
        # What moves the sign-up rate: each curve splits past pitches into eight equal groups.
        "drivers": {
            "savings": curve(decided["estimated_monthly_savings_rs"]),
            "flats": curve(decided["num_flats"]),
            "distance": curve(decided["distance_to_solar_farm_km"]),
        },
    }


class PreviewRequest(BaseModel):
    society: store.NewSociety
    params: ScenarioParams


@app.post("/api/preview")
def preview(req: PreviewRequest):
    """Score a society the client is typing in, at their farm's distance and price, without saving it."""
    _check_site(req.params)
    try:
        req.society.check()
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    started = time.perf_counter()
    r = score(store.to_frame([req.society.model_dump()]), req.params).iloc[0]
    contrib = explain(r)
    return {
        "prob": round(float(r["conversion_probability"]), 4),
        "distance_km": float(r["distance_km"]),
        "offer": float(r["solar_offer_rs_per_unit"]),
        "monthly_savings": float(r["monthly_savings_rs"]),
        "savings_per_flat": float(r["savings_per_flat_rs"]),
        "eligible": bool(r["eligible"]),
        "reason": r["ineligible_reason"],
        "reasons": reasons(r),
        "contributions": [{"feature": k, "value": round(v, 3)} for k, v in contrib.items()],
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
    }


@app.get("/api/pipeline-trend")
def pipeline_trend(days: int = Query(30, ge=7, le=365)):
    """The client's societies in each stage over the last `days` days: daily up to a month, weekly beyond."""
    return store.trend(days)


@app.post("/api/my-societies")
def add_society(society: store.NewSociety):
    try:
        store.add(society)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return {"id": society.id}


class NewSocietyBatch(BaseModel):
    societies: list[store.NewSociety] = Field(min_length=1, max_length=1000)


@app.post("/api/my-societies/batch")
def add_societies(batch: NewSocietyBatch):
    try:
        store.add_many(batch.societies)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return {"added": len(batch.societies)}


class StageUpdate(BaseModel):
    stage: str


@app.patch("/api/my-societies/{society_id}")
def update_society(society_id: str, update: StageUpdate):
    try:
        found = store.set_stage(society_id, update.stage)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    if not found:
        raise HTTPException(status_code=404, detail=f"Unknown society '{society_id}'")
    return {"id": society_id, "stage": update.stage}


@app.delete("/api/my-societies/{society_id}")
def delete_society(society_id: str):
    if not store.remove(society_id):
        raise HTTPException(status_code=404, detail=f"Unknown society '{society_id}'")
    return {"id": society_id}


@app.post("/api/pitch")
def write_pitch(req: pitch.PitchRequest):
    """A tailored pitch for one society or a group, written from the scenario's numbers."""
    _check_site(req.params)
    try:
        return pitch.write_pitch(req)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.websocket("/ws/live")
async def live(ws: WebSocket):
    """Streams one classified dataset row per message; accepts control/reset messages."""
    await ws.accept()
    # Wait for the client to press Start before streaming.
    sim = LiveClassifier(paused=True)

    async def receive():
        while True:
            msg = await ws.receive_json()
            try:
                sim.handle(msg)
            except (ValidationError, KeyError, ValueError) as e:
                await ws.send_json({"type": "error", "detail": str(e)})

    receiver = asyncio.create_task(receive())
    try:
        while not receiver.done():
            if not sim.paused:
                msg = sim.tick()
                await ws.send_json(msg)
                if msg["type"] == "done":
                    sim.paused = True
            await asyncio.sleep(sim.interval)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        receiver.cancel()
