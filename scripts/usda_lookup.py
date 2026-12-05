"""Resolve nutrition for each Northstar food class from USDA FoodData Central.

Uses FDC's free bulk JSON releases (no API key, no rate limit):
  - SR Legacy (2018-04)
  - FNDDS / Survey foods (2024-10-31)
Each food is pinned to an exact FDC description, so results are reproducible.
Writes data/processed/usda_nutrients.json (per-100 g values, portion, fdcId).

Usage: uv run python scripts/usda_lookup.py
"""
from __future__ import annotations

import json
import re
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "usda"
OUT = ROOT / "data" / "processed" / "usda_nutrients.json"
BASE = "https://fdc.nal.usda.gov/fdc-datasets/"
RELEASES = {
    "sr": ("FoodData_Central_sr_legacy_food_json_2018-04.zip", "SRLegacyFoods"),
    "survey": ("FoodData_Central_survey_food_json_2024-10-31.zip", "SurveyFoods"),
}

# dataset class -> (release, exact FDC description, display name, portion regex or grams)
FOODS = {
    "burger":    ("survey", "Cheeseburger, from fast food, 1 small patty", "Cheeseburger", r"^1 (cheeseburger|sandwich)"),
    "fries":     ("survey", "Potato, french fries, fast food", "French fries", r"medium"),
    "drinks":    ("survey", "Soft drink, cola", "Cola", r"^1 can"),
    "carrots":   ("sr", "Carrots, baby, raw", "Baby carrots", 85),
    "chocolate": ("sr", "Chocolate, dark, 70-85% cacao solids", "Dark chocolate", 30),
    "pizza":     ("survey", "Pizza, cheese, from restaurant or fast food, medium crust", "Cheese pizza", r"^1 piece, large pizza"),
    "salmon":    ("sr", "Fish, salmon, Atlantic, farmed, cooked, dry heat", "Grilled salmon", 150),
    "noodles":   ("survey", "Lo mein, meatless", "Veggie lo mein", r"^1 cup"),
    "pickles":   ("sr", "Pickles, cucumber, dill or kosher dill", "Dill pickle", 65),
    "ice-cream": ("sr", "Ice creams, vanilla", "Vanilla ice cream", 100),
    "chips":     ("sr", "Snacks, potato chips, plain, salted", "Potato chips", 28),
    "wings":     ("survey", "Chicken wing, fried, coated, from restaurant", "Fried chicken wings", r"^1 wing, any size"),
    # not an audio class: beer sips reuse the "drinks" clips; the ethanol sensor tells them apart
    "beer":      ("sr", "Alcoholic beverage, beer, regular, all", "Lager", r"^can$"),
}
# portion multipliers for "regex" portions (e.g. two slices of pizza)
PORTION_MULT = {"pizza": 2, "noodles": 1.5, "wings": 4}

# FDC nutrient ids -> our keys (first id present wins)
NUTRIENTS = {
    "kcal": [1008, 2047, 2048],
    "protein_g": [1003],
    "fat_g": [1004],
    "carbs_g": [1005, 1050],
    "sugar_g": [2000, 1063],
    "fiber_g": [1079],
    "satfat_g": [1258],
    "sodium_mg": [1093],
    "potassium_mg": [1092],
    "calcium_mg": [1087],
    "caffeine_mg": [1057],
    "alcohol_g": [1018],
    "water_g": [1051],
}


def load(release: str) -> list[dict]:
    zname, key = RELEASES[release]
    RAW.mkdir(parents=True, exist_ok=True)
    zpath = RAW / zname
    if not zpath.exists():
        print("downloading", zname)
        urllib.request.urlretrieve(BASE + zname, zpath)
    with zipfile.ZipFile(zpath) as z:
        name = next(n for n in z.namelist() if n.endswith(".json"))
        with z.open(name) as f:
            return json.load(f)[key]


def per100(food: dict) -> dict:
    by_id = {n["nutrient"]["id"]: n.get("amount") for n in food.get("foodNutrients", []) if "nutrient" in n}
    out = {}
    for key, ids in NUTRIENTS.items():
        out[key] = next((round(float(by_id[i]), 2) for i in ids if by_id.get(i) is not None), 0.0)
    return out


def portion(cls: str, food: dict, spec) -> tuple[float, str]:
    if isinstance(spec, (int, float)):
        return float(spec), f"{spec} g"
    for p in sorted(food.get("foodPortions", []), key=lambda p: p.get("sequenceNumber", 99)):
        desc = p.get("portionDescription") or p.get("modifier") or ""
        if re.search(spec, desc, re.I):
            m = PORTION_MULT.get(cls, 1)
            label = desc if m == 1 else f"{m:g} × {desc}"
            return round(p["gramWeight"] * m, 1), label
    raise SystemExit(f"{cls}: no portion matching {spec!r}")


def main() -> None:
    db = {r: {f["description"]: f for f in load(r)} for r in RELEASES}
    out = {}
    for cls, (rel, desc, name, spec) in FOODS.items():
        f = db[rel].get(desc) or SystemExit(f"{cls}: {desc!r} not found in {rel}")
        if isinstance(f, SystemExit):
            raise f
        grams, plabel = portion(cls, f, spec)
        n = per100(f)
        out[cls] = {
            "name": name,
            "fdcId": f["fdcId"],
            "fdcDescription": desc,
            "dataType": "SR Legacy" if rel == "sr" else "Survey (FNDDS)",
            "portion_g": grams,
            "portionLabel": plabel,
            "per100g": n,
        }
        print(f"{cls:10s} {f['fdcId']:>8}  {desc[:52]:52s} {n['kcal']:5.0f} kcal/100g  portion {grams:g} g")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=2))
    print("wrote", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()
