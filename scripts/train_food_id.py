"""Train the acoustic food-ID model and produce out-of-fold predictions.

Model: standardized clip features -> multinomial logistic regression.
Evaluation: GroupKFold by source video, so a clip is never scored by a model
that heard other clips from the same YouTube video (the dataset authors'
recommended "grouped holdout" protocol).

Writes:
  data/processed/food_id_oof.json      clip -> {class: probability} (out-of-fold)
  data/processed/food_id_metrics.json  accuracy, top-3, per-class recall, confusion
Usage: uv run python scripts/train_food_id.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "data" / "processed"


def main() -> None:
    metas = json.loads((P / "clips.json").read_text())
    X = np.load(P / "features.npz")["X"]
    y = np.array([m["cls"] for m in metas])
    groups = np.array([f'{m["cls"]}/{m["video"]}' for m in metas])
    classes = sorted(set(y))
    idx = {c: i for i, c in enumerate(classes)}

    oof = np.zeros((len(y), len(classes)))
    n_splits = min(5, min(len({g for g, c in zip(groups, y) if c == k}) for k in classes))
    for tr, te in GroupKFold(n_splits=n_splits).split(X, y, groups):
        model = make_pipeline(StandardScaler(), LogisticRegression(C=0.05, max_iter=4000))
        model.fit(X[tr], y[tr])
        proba = model.predict_proba(X[te])
        for j, c in enumerate(model.classes_):
            oof[te, idx[c]] = proba[:, j]

    pred = np.array(classes)[oof.argmax(1)]
    top3 = np.mean([y[i] in np.array(classes)[np.argsort(-oof[i])[:3]] for i in range(len(y))])
    acc = float((pred == y).mean())
    conf = [[int(((y == a) & (pred == b)).sum()) for b in classes] for a in classes]
    recall = {c: float((pred[y == c] == c).mean()) for c in classes}
    # evidence accumulation: a device hears several bites of the same food, so sum
    # log-probabilities over k random bites (out-of-fold) and score the argmax
    rng = np.random.default_rng(0)
    logp = np.log(np.clip(oof, 1e-6, 1))
    by_bites = {}
    for k in (1, 3, 5, 8):
        hits = 0
        trials = 0
        for c in classes:
            rows = np.where(y == c)[0]
            for _ in range(400):
                pick = rng.choice(rows, size=min(k, len(rows)), replace=False)
                hits += int(np.argmax(logp[pick].sum(0)) == idx[c])
                trials += 1
        by_bites[str(k)] = hits / trials
    metrics = {"clips": len(y), "classes": classes, "folds": n_splits, "accuracy": acc,
               "top3": float(top3), "recall": recall, "confusion": conf,
               "chance": 1 / len(classes), "accuracy_by_bites": by_bites}
    (P / "food_id_metrics.json").write_text(json.dumps(metrics, indent=2))
    (P / "food_id_oof.json").write_text(json.dumps(
        {m["clip"]: {c: round(float(oof[i, idx[c]]), 4) for c in classes} for i, m in enumerate(metas)}))
    print(f"clips={len(y)} classes={len(classes)} folds={n_splits}  "
          f"top-1={acc:.1%}  top-3={top3:.1%}  (chance {1/len(classes):.1%})")
    print("  accumulated over k bites:", {k: f"{v:.0%}" for k, v in by_bites.items()})
    for c in classes:
        print(f"  {c:10s} recall {recall[c]:.0%}")


if __name__ == "__main__":
    main()
