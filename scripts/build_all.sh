#!/usr/bin/env bash
# Rebuild the Northstar demo end to end.
# Needs Kaggle credentials (KAGGLE_USERNAME/KAGGLE_KEY or ~/.kaggle/kaggle.json) for step 1.
set -euo pipefail
cd "$(dirname "$0")/.."
PER_CLASS="${PER_CLASS:-36}"

uv run python scripts/fetch_dataset.py --per-class "$PER_CLASS"   # 1. chewing clips (Kaggle)
uv run python scripts/usda_lookup.py                              # 2. nutrition (USDA FDC bulk)
uv run python scripts/analyze_audio.py                            # 3. chew detection + features
uv run python scripts/train_food_id.py                            # 4. food-ID model (grouped CV)
uv run python scripts/build_sessions.py                           # 5. sessions + audio -> web/
echo "Done. Open web/index.html (or: python3 -m http.server -d web 8000)"
