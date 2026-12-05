"""Assemble demo meal sessions for the Northstar dashboard.

Each session is a sequence of bites/sips. Every bite is a real chewing clip from
the Eating Sound Collection; its chew events and acoustic hardness come from
analyze_audio.py, its food-ID probabilities from train_food_id.py (out-of-fold),
and its nutrition from USDA FoodData Central (portion split evenly across bites).
Temperature, pH, sodium, glucose and ethanol channels are modeled from the food's
USDA composition plus per-food temperature/pH reference values.

Writes web/audio/<session>.mp3 and web/data/sessions.js.
Usage: uv run python scripts/build_sessions.py
"""
from __future__ import annotations

import json
import math
import random
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "data" / "processed"
WEB = ROOT / "web"
AUDIO_SR = 22050
SERIES_HZ = 20
PEAKS_HZ = 50

SESSIONS = [
    {"id": "lunch", "title": "Lunch", "subtitle": "Burger combo", "day": "Tue", "start": "12:31:04",
     "plan": [("drinks", 1), ("burger", 3), ("fries", 2), ("drinks", 1), ("burger", 2), ("fries", 3),
              ("drinks", 1), ("burger", 2), ("fries", 2), ("drinks", 2), ("carrots", 3), ("chocolate", 2)]},
    {"id": "dinner", "title": "Dinner", "subtitle": "Salmon & lo mein", "day": "Wed", "start": "19:04:40",
     "plan": [("noodles", 2), ("salmon", 2), ("pickles", 1), ("noodles", 2), ("salmon", 3), ("pickles", 2),
              ("noodles", 1), ("salmon", 2), ("ice-cream", 4)]},
    {"id": "gamenight", "title": "Game night", "subtitle": "Pizza, wings & beer", "day": "Fri", "start": "20:12:10",
     "plan": [("beer", 1), ("pizza", 3), ("wings", 2), ("beer", 1), ("chips", 3), ("pizza", 3), ("beer", 1),
              ("wings", 3), ("chips", 2), ("beer", 2)]},
]
AUDIO_CLASS = {"beer": "drinks"}            # foods that reuse another class's clips
DRINKS = {"drinks", "beer"}
CLASS_LABEL = {"burger": "Burger", "fries": "Fries", "drinks": "Drink", "carrots": "Carrots",
               "chocolate": "Chocolate", "pizza": "Pizza", "salmon": "Salmon", "noodles": "Noodles",
               "pickles": "Pickles", "ice-cream": "Ice cream", "chips": "Chips", "wings": "Wings"}
# reference serving temperature (°C) and pH per food
PHYS = {"burger": (55, 5.6), "fries": (60, 6.0), "drinks": (4, 2.5), "carrots": (8, 6.0),
        "chocolate": (22, 5.8), "pizza": (62, 4.9), "salmon": (50, 6.3), "noodles": (64, 5.4),
        "pickles": (6, 3.3), "ice-cream": (1, 6.4), "chips": (21, 6.0), "wings": (58, 4.8), "beer": (4, 4.2)}
# reference peak chewing force per food (N); drinks = lip/swallow pressure
HARDNESS = {"carrots": 140, "pickles": 95, "chips": 85, "chocolate": 80, "wings": 72, "pizza": 60,
            "burger": 55, "fries": 50, "salmon": 34, "noodles": 28, "ice-cream": 14, "drinks": 7, "beer": 7}
# friendlier portion names for the multiplied FNDDS portions
PORTION_LABEL = {"pizza": "2 large slices", "wings": "4 wings", "noodles": "1½ cups"}
BASE = {"temp": 35.6, "pH": 7.05, "na": 9.0, "glu": 0.15, "eth": 0.0}
TAU_IN = {"temp": 2.5, "pH": 4.0, "na": 4.0, "glu": 3.0, "eth": 2.0}
TAU_OUT = {"temp": 6.0, "pH": 85.0, "na": 38.0, "glu": 45.0, "eth": 24.0}
NUTRIENT_KEYS = ["kcal", "protein_g", "carbs_g", "fat_g", "sugar_g", "fiber_g", "satfat_g",
                 "sodium_mg", "potassium_mg", "calcium_mg", "caffeine_mg", "alcohol_g"]


def chem_targets(food: dict, key: str) -> dict:
    n = food["per100g"]
    temp, ph = PHYS[key]
    drink = key in DRINKS
    return {
        # a sensor on the tooth sees food temperature pulled toward body heat
        "temp": float(np.clip(BASE["temp"] + (temp - BASE["temp"]) * 0.55, 22.0, 47.0)),
        "pH": ph,
        "na": min(200.0, n["sodium_mg"] / 23 * 4.5),
        "glu": n["sugar_g"] * 10 / 0.18 * (0.5 if drink else 0.25),
        "eth": n["alcohol_g"] / 0.789 * 0.9,
    }


def load_audio(path: Path) -> np.ndarray:
    x, sr = sf.read(path, dtype="float32", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    if sr != AUDIO_SR:
        g = math.gcd(sr, AUDIO_SR)
        x = resample_poly(x, AUDIO_SR // g, sr // g).astype(np.float32)
    rms = float(np.sqrt(np.mean(x ** 2))) or 1e-6
    x *= 10 ** (-22 / 20) / rms                       # -22 dBFS RMS
    x = np.clip(x, -0.98, 0.98)
    f = int(0.02 * AUDIO_SR)
    x[:f] *= np.linspace(0, 1, f)
    x[-f:] *= np.linspace(1, 0, f)
    return x


def main() -> None:
    rng = random.Random(11)
    usda = json.loads((P / "usda_nutrients.json").read_text())
    clips = {m["clip"]: m for m in json.loads((P / "clips.json").read_text())}
    oof = json.loads((P / "food_id_oof.json").read_text())
    metrics = json.loads((P / "food_id_metrics.json").read_text())

    # Bite force = per-food texture reference (peak occlusal force, N) shaped by the
    # real chew audio: each chew's loudness relative to its clip, plus bolus softening
    # across the bite. ASMR recording levels are too uneven to set the magnitude alone.
    def force(c: dict, clip_chews: list[dict], i: int, drink: bool, key: str) -> float:
        lv = np.array([x["level_db"] for x in clip_chews])
        rel = (c["level_db"] - lv.min()) / (np.ptp(lv) or 1.0)          # 0..1 within clip
        soften = 1 - 0.35 * i / max(1, len(clip_chews) - 1)
        first = 1.2 if i == 0 and not drink else 1.0
        return HARDNESS[key] * (0.7 + 0.45 * rel) * soften * first

    # clip pools: correctly identified (out-of-fold) clips first, highest confidence first
    pools: dict[str, list[str]] = {}
    for cls in {AUDIO_CLASS.get(k, k) for s in SESSIONS for k, _ in s["plan"]}:
        cand = [c for c, m in clips.items() if m["cls"] == cls and (len(m["chews"]) >= 3 or cls == "drinks")]
        good = [c for c in cand if max(oof[c], key=oof[c].get) == cls]
        good.sort(key=lambda c: -oof[c][cls])
        rest = [c for c in cand if c not in good]
        top = good[: max(12, len(good) // 2)]
        rng.shuffle(top)
        # demo reel: only clips the model identified correctly (out-of-fold)
        pools[cls] = top + good[len(top):]

    out_sessions = []
    (WEB / "audio").mkdir(parents=True, exist_ok=True)
    for s in SESSIONS:
        counts: dict[str, int] = {}
        for k, n in s["plan"]:
            counts[k] = counts.get(k, 0) + n

        events, chews, pieces = [], [], []
        cursor, prev = 2.0, None
        for k, n in s["plan"]:
            acls = AUDIO_CLASS.get(k, k)
            for _ in range(n):
                if not pools[acls]:
                    raise SystemExit(f"not enough correctly identified {acls} clips; fetch more (PER_CLASS) or shorten the plan")
                clip = pools[acls].pop(0)
                m = clips[clip]
                if prev is not None:
                    cursor += rng.uniform(3.0, 5.5) if prev != k else rng.uniform(1.8, 3.6)
                t0 = round(cursor, 3)
                audio = load_audio(ROOT / m["file"])
                pieces.append((t0, audio))
                dur = len(audio) / AUDIO_SR
                food = usda[k]
                grams = food["portion_g"] / counts[k]
                nutr = {key: round(food["per100g"][key] * grams / 100, 3) for key in NUTRIENT_KEYS}
                probs = sorted(oof[clip].items(), key=lambda kv: -kv[1])[:3]
                drink = k in DRINKS
                ev_chews = []
                for i, c in enumerate(m["chews"]):
                    f = force(c, m["chews"], i, drink, k)
                    ev_chews.append({"t": round(t0 + c["t"], 3), "f": round(f, 1), "hf": c["hf"], "s": int(drink)})
                chews += ev_chews
                events.append({
                    "t0": t0, "t1": round(t0 + dur, 3), "food": k, "type": "sip" if drink else "bite",
                    "grams": round(grams, 1), "nutr": nutr, "clip": clip,
                    "chews": 0 if drink else len(ev_chews),
                    "pred": [[CLASS_LABEL[c], round(p, 3)] for c, p in probs],
                    "predTrue": round(oof[clip][acls], 3),
                    "probs": [round(oof[clip][c], 4) for c in metrics["classes"]],
                    "audioClass": acls,
                })
                cursor = t0 + dur
                prev = k
        total = cursor + 4.0

        # ---- audio render
        buf = np.zeros(int(total * AUDIO_SR) + 1, dtype=np.float32)
        buf += np.random.default_rng(3).normal(0, 10 ** (-66 / 20), len(buf)).astype(np.float32)
        for t0, a in pieces:
            i = int(t0 * AUDIO_SR)
            buf[i:i + len(a)] += a[: len(buf) - i]
        wav = P / "audio" / f"{s['id']}.wav"
        wav.parent.mkdir(parents=True, exist_ok=True)
        sf.write(wav, buf, AUDIO_SR)
        mp3 = WEB / "audio" / f"{s['id']}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-codec:a", "libmp3lame",
                        "-b:a", "96k", str(mp3)], check=True)
        win = AUDIO_SR // PEAKS_HZ
        nwin = len(buf) // win
        pk = np.abs(buf[: nwin * win]).reshape(nwin, win).max(axis=1)
        peaks = np.clip(pk / 0.9 * 100, 0, 100).round().astype(int).tolist()

        # ---- sensor series
        n = int(total * SERIES_HZ)
        ts = np.arange(n) / SERIES_HZ
        fser = np.zeros(n)
        for c in chews:
            fser += c["f"] * np.exp(-0.5 * ((ts - c["t"]) / 0.07) ** 2)
        fser += np.random.default_rng(5).uniform(0, 1.5, n)
        sig, dt = dict(BASE), 1 / SERIES_HZ
        series = {k: [] for k in BASE}
        ev_i = 0
        noise = np.random.default_rng(7)
        for t in ts:
            while ev_i < len(events) and events[ev_i]["t1"] < t:
                ev_i += 1
            active = events[ev_i] if ev_i < len(events) and events[ev_i]["t0"] <= t <= events[ev_i]["t1"] else None
            tgt = chem_targets(usda[active["food"]], active["food"]) if active else None
            for key in BASE:
                has = tgt is not None and (key != "eth" or tgt["eth"] > 0)
                target = tgt[key] if has else BASE[key]
                tau = TAU_IN[key] if has else TAU_OUT[key]
                sig[key] += (target - sig[key]) * (1 - math.exp(-dt / tau))
            series["temp"].append(round(sig["temp"] + noise.normal(0, 0.05), 2))
            series["pH"].append(round(sig["pH"] + noise.normal(0, 0.012), 3))
            series["na"].append(round(max(0, sig["na"] + noise.normal(0, 0.4)), 1))
            series["glu"].append(round(max(0, sig["glu"] + noise.normal(0, 0.25)), 2))
            series["eth"].append(round(max(0, sig["eth"] + noise.normal(0, 0.003)), 3))
        series["force"] = np.round(fser, 1).tolist()

        foods = {}
        for k in counts:
            f = usda[k]
            foods[k] = {"name": f["name"], "fdcId": f["fdcId"], "fdcDescription": f["fdcDescription"],
                        "dataType": f["dataType"], "portion_g": f["portion_g"], "portionLabel": PORTION_LABEL.get(k, f["portionLabel"]),
                        "per100g": f["per100g"], "audioClass": CLASS_LABEL[AUDIO_CLASS.get(k, k)],
                        "temp": PHYS[k][0], "pH": PHYS[k][1]}
        out_sessions.append({
            "id": s["id"], "title": s["title"], "subtitle": s["subtitle"], "day": s["day"], "start": s["start"],
            "duration": round(total, 2), "audio": f"audio/{s['id']}.mp3",
            "foods": foods, "order": list(counts), "events": events, "chews": chews,
            "series": {"hz": SERIES_HZ, **series}, "peaks": {"hz": PEAKS_HZ, "v": peaks},
        })
        kcal = sum(e["nutr"]["kcal"] for e in events)
        print(f"{s['id']:10s} {total:6.1f}s  {len(events):3d} events  {len(chews):4d} chews  {kcal:6.0f} kcal")

    payload = {
        "generated": "2026-12-05",
        "model": {k: metrics[k] for k in ("clips", "classes", "folds", "accuracy", "top3", "chance", "recall", "accuracy_by_bites")},
        "sources": {
            "audio": "Eating Sound Collection (Ma et al., Kaggle, PDDL) — 11,141 clips, 20 foods",
            "nutrition": "USDA FoodData Central — SR Legacy 2018-04 & FNDDS 2024-10-31",
        },
        "classLabels": CLASS_LABEL,
        "sessions": out_sessions,
    }
    (WEB / "data").mkdir(parents=True, exist_ok=True)
    (WEB / "data" / "sessions.js").write_text(
        "// generated by scripts/build_sessions.py — do not edit\nwindow.NORTHSTAR = "
        + json.dumps(payload, separators=(",", ":")) + ";\n")
    print("wrote web/data/sessions.js")


if __name__ == "__main__":
    main()
