"""Chew detection + acoustic features for every downloaded clip.

For each clip in data/raw/clips_rd/<class>/*.wav:
  * resample to 16 kHz, 10 ms STFT frames, 40-band log-mel spectrogram
  * chew events = peaks of the smoothed loudness envelope
    (min 0.28 s apart, >= 5 dB prominence, above the clip's noise floor)
  * per-chew features: level, prominence, high-frequency ratio (>3 kHz), spectral centroid
  * clip-level feature vector (log-mel mean/std + texture stats) for the food-ID model

Writes data/processed/clips.json and data/processed/features.npz.
Usage: uv run python scripts/analyze_audio.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import find_peaks, resample_poly, stft

ROOT = Path(__file__).resolve().parent.parent
CLIPS = ROOT / "data" / "raw" / "clips_rd"
OUT = ROOT / "data" / "processed"
SR = 16000
HOP = 160          # 10 ms
NFFT = 512
N_MELS = 40


def mel_filterbank(sr=SR, n_fft=NFFT, n_mels=N_MELS, fmin=50.0, fmax=8000.0) -> np.ndarray:
    hz2mel = lambda f: 2595 * np.log10(1 + f / 700)
    mel2hz = lambda m: 700 * (10 ** (m / 2595) - 1)
    mels = np.linspace(hz2mel(fmin), hz2mel(fmax), n_mels + 2)
    bins = np.floor((n_fft + 1) * mel2hz(mels) / sr).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1))
    for i in range(n_mels):
        l, c, r = bins[i], bins[i + 1], bins[i + 2]
        if c > l:
            fb[i, l:c] = (np.arange(l, c) - l) / (c - l)
        if r > c:
            fb[i, c:r] = (r - np.arange(c, r)) / (r - c)
    return fb


FB = mel_filterbank()
FREQS = np.linspace(0, SR / 2, NFFT // 2 + 1)


def load(path: Path) -> np.ndarray:
    x, sr = sf.read(path, dtype="float32", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    peak = np.abs(x).max() or 1.0
    x /= peak
    if sr != SR:
        g = np.gcd(sr, SR)
        x = resample_poly(x, SR // g, sr // g)
    return x.astype(np.float32)


def smooth(v: np.ndarray, n: int) -> np.ndarray:
    k = np.hanning(n)
    return np.convolve(v, k / k.sum(), mode="same")


def analyze(path: Path) -> tuple[dict, np.ndarray]:
    x = load(path)
    _, _, Z = stft(x, fs=SR, nperseg=NFFT, noverlap=NFFT - HOP, boundary=None, padded=False)
    P = np.abs(Z) ** 2 + 1e-12                       # (freq, frames)
    logmel = np.log10(FB @ P + 1e-10)                # (mels, frames)
    energy = P.sum(axis=0)
    db = 10 * np.log10(energy)
    env = smooth(db, 7)                              # ~70 ms smoothing
    hf = P[FREQS > 3000].sum(axis=0) / energy
    centroid = (FREQS[:, None] * P).sum(axis=0) / energy
    flux = np.maximum(0, np.diff(logmel, axis=1)).sum(axis=0)

    floor = np.percentile(env, 20)
    peaks, props = find_peaks(env, distance=28, prominence=5, height=floor + 6)
    chews = []
    for p, prom in zip(peaks, props["prominences"]):
        w = slice(max(0, p - 3), p + 4)
        chews.append({
            "t": round(p * HOP / SR, 3),
            "level_db": round(float(env[p] - env.max()), 2),     # relative to clip max
            "prom_db": round(float(prom), 2),
            "hf": round(float(hf[w].mean()), 4),
            "centroid": round(float(centroid[w].mean()), 1),
        })

    dur = len(x) / SR
    feat = np.concatenate([
        logmel.mean(axis=1), logmel.std(axis=1),
        [hf.mean(), hf.std(), np.log(centroid.mean()), flux.mean(), flux.std(),
         env.std(), len(chews) / dur,
         np.mean([c["prom_db"] for c in chews]) if chews else 0.0],
    ]).astype(np.float32)
    meta = {
        "file": str(path.relative_to(ROOT)),
        "cls": path.parent.name,
        "video": path.stem.rsplit("_", 1)[0],
        "clip": path.stem,
        "duration": round(dur, 3),
        "chews": chews,
        "hf_mean": round(float(hf.mean()), 4),
    }
    return meta, feat


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    files = sorted(CLIPS.glob("*/*.wav"))
    metas, feats = [], []
    for i, f in enumerate(files):
        try:
            m, v = analyze(f)
        except Exception as e:  # corrupt/partial download
            print(f"\nskip {f.name}: {e}")
            continue
        metas.append(m)
        feats.append(v)
        print(f"\ranalyzed {i + 1}/{len(files)}", end="", flush=True)
    print()
    (OUT / "clips.json").write_text(json.dumps(metas))
    np.savez(OUT / "features.npz", X=np.stack(feats), clips=np.array([m["clip"] for m in metas]))

    by = {}
    for m in metas:
        by.setdefault(m["cls"], []).append(m)
    print(f"{'class':10s} clips  chews/s  hf_ratio")
    for c, ms in sorted(by.items()):
        rate = np.mean([len(m["chews"]) / m["duration"] for m in ms])
        print(f"{c:10s} {len(ms):5d}  {rate:7.2f}  {np.mean([m['hf_mean'] for m in ms]):.3f}")


if __name__ == "__main__":
    main()
