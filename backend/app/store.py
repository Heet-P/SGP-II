"""Societies the client adds themselves, kept in a small SQLite file next to the backend.

They join the dataset's Pending societies in every scenario, so a new entry is scored,
ranked, placed on the map and considered for pitch groups like any other lead.
"""

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from pydantic import BaseModel, Field

from .dataset import approx_coords

DB_PATH = Path(__file__).resolve().parents[1] / "solarleads.db"

STAGES = ["New", "Pitched", "Signed", "Lost"]

# The dataset's city -> district mapping; a client picks a city and the model needs its district.
CITY_DISTRICT = {
    "Ahmednagar": "Ahmednagar", "Akola": "Akola", "Amravati": "Amravati", "Aurangabad": "Aurangabad",
    "Chandrapur": "Chandrapur", "Dhule": "Dhule", "Jalgaon": "Jalgaon", "Kalyan": "Thane",
    "Kolhapur": "Kolhapur", "Latur": "Latur", "Mumbai": "Mumbai Suburban", "Nagpur": "Nagpur",
    "Nanded": "Nanded", "Nashik": "Nashik", "Navi Mumbai": "Thane", "Panvel": "Raigad", "Pune": "Pune",
    "Sangli": "Sangli", "Solapur": "Solapur", "Thane": "Thane",
}
PROVIDERS = ["Adani Electricity", "BEST", "MSEDCL", "Tata Power"]


class NewSociety(BaseModel):
    # Chosen by the client when the form opens, so the preview and the saved society
    # get the same map position (and so the same distance and score).
    id: str = Field(pattern=r"^C-[A-Za-z0-9]{4,32}$")
    name: str = Field(min_length=1, max_length=120)
    city: str
    current_provider: str
    num_flats: int = Field(gt=0, le=20000)
    avg_monthly_consumption_kwh: float = Field(gt=0)
    current_tariff_rs_per_unit: float = Field(gt=0)
    building_age_years: int = Field(ge=0, le=150)
    contact_name: str = Field("", max_length=120)

    def check(self):
        if self.city not in CITY_DISTRICT:
            raise ValueError(f"Unknown city '{self.city}'")
        if self.current_provider not in PROVIDERS:
            raise ValueError(f"Unknown electricity company '{self.current_provider}'")


def _db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS societies (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, current_provider TEXT NOT NULL,
        num_flats INTEGER NOT NULL, avg_monthly_consumption_kwh REAL NOT NULL,
        current_tariff_rs_per_unit REAL NOT NULL, building_age_years INTEGER NOT NULL,
        contact_name TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'New', created_at TEXT NOT NULL)""")
    return con


# Bumped on every write so cached results (pitch groups) are rebuilt with the new societies.
_version = 0


def version() -> int:
    return _version


def _changed():
    global _version
    _version += 1


def add(s: NewSociety):
    s.check()
    with _db() as con:
        con.execute("INSERT OR REPLACE INTO societies VALUES (?,?,?,?,?,?,?,?,?,?,?)", (
            s.id, s.name.strip(), s.city, s.current_provider, s.num_flats, s.avg_monthly_consumption_kwh,
            s.current_tariff_rs_per_unit, s.building_age_years, s.contact_name.strip(), "New",
            datetime.now(timezone.utc).isoformat(timespec="seconds")))
    _changed()


def add_many(items: list[NewSociety]):
    for s in items:
        s.check()
    with _db() as con:
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        con.executemany("INSERT OR REPLACE INTO societies VALUES (?,?,?,?,?,?,?,?,?,?,?)", [(
            s.id, s.name.strip(), s.city, s.current_provider, s.num_flats, s.avg_monthly_consumption_kwh,
            s.current_tariff_rs_per_unit, s.building_age_years, s.contact_name.strip(), "New", now) for s in items])
    _changed()


def set_stage(society_id: str, stage: str) -> bool:
    if stage not in STAGES:
        raise ValueError(f"stage must be one of {STAGES}")
    with _db() as con:
        changed = con.execute("UPDATE societies SET stage = ? WHERE id = ?", (stage, society_id)).rowcount
    # Stage does not change scores or groups, so the cache version stays the same.
    return changed > 0


def remove(society_id: str) -> bool:
    with _db() as con:
        changed = con.execute("DELETE FROM societies WHERE id = ?", (society_id,)).rowcount
    if changed:
        _changed()
    return changed > 0


def to_frame(rows: list[dict]) -> pd.DataFrame:
    """Rows in the same shape as dataset.load_societies(), so scoring treats them alike."""
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    coords = [approx_coords(i, c) for i, c in zip(df["id"], df["city"])]
    return pd.DataFrame({
        "society_id": df["id"],
        "society_name": df["name"],
        "city": df["city"],
        "district": df["city"].map(CITY_DISTRICT),
        "current_provider": df["current_provider"],
        "num_flats": df["num_flats"].astype(int),
        "avg_monthly_consumption_kwh": df["avg_monthly_consumption_kwh"].astype(float),
        "current_tariff_rs_per_unit": df["current_tariff_rs_per_unit"].astype(float),
        "building_age_years": df["building_age_years"].astype(int),
        "latitude": [c[0] for c in coords],
        "longitude": [c[1] for c in coords],
        "active_flats": df["num_flats"].astype(int),
        "source": "yours",
        "stage": df.get("stage", "New"),
        "contact_name": df.get("contact_name", ""),
        "created_at": df.get("created_at", ""),
    })


def frame() -> pd.DataFrame:
    with _db() as con:
        rows = [dict(r) for r in con.execute("SELECT * FROM societies ORDER BY created_at")]
    return to_frame(rows)
