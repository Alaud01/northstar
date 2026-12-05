# Northstar — smart tooth demo

A sensor crown on the first molar that tracks what you eat as you eat it: chewing,
bite force, oral chemistry, food identity, and calories and macros per bite.
This repo is the hackathon demo. It's a dashboard that replays three meal sessions,
built from real chewing audio and real USDA nutrition data, plus a live mode that
reads trackpad pressure as bite force.

## Run it

```bash
xdg-open web/index.html          # or: python3 -m http.server -d web 8000
```

Press **play** (or the space bar). You'll hear the chewing audio while the readings update.
Switch meals with the tabs at the top. Deep link: `index.html#s=gamenight&t=60`.

### Try it live (trackpad pressure)

Pick **Try it live** (or open `index.html#live`), choose a food, and press on the bite pad.
Each press is one chew. A bite is logged after the food's usual chew count, which is learned
from the recordings. Calories and macros come from the food's USDA record.

- **Real pressure:** a Mac Force Touch trackpad keeps measuring after the click. Safari's
  `webkitForce` runs 0–1 before the click, 1–2 after it, and 2–3 past the deep click. Chrome's
  `PointerEvent.pressure` restarts at each click, so the stages are stitched together. Force maps to
  0–200 N: the click is about 50 N, the deep click about 120 N, and the hardest press 200 N. The pad shows
  the raw value. Turn on *System Settings → Trackpad → Force Click and haptic feedback* to use the full range.
  A pen with pressure also works.
- **Everywhere else:** press and hold (mouse, touch, or the Space key). A force typical for that
  food builds up, and the page labels it *Simulated pressure*.

**Dia, Arc, Chrome (Chromium) on a Mac:** these browsers only tell a page that a click happened,
not how hard you pressed. Start the demo with the trackpad bridge instead of a plain server:

```bash
python3 scripts/live_server.py        # serves web/ and streams trackpad pressure
open http://localhost:8000/#live      # in Dia
```

The bridge reads every finger on the trackpad through macOS's private MultitouchSupport framework
(the same source tools like BetterTouchTool use). It streams pressure to the page at `/trackpad`,
so the pad badge reads **Trackpad sensor · real pressure**. Rest a finger with the pointer over the
pad and press. Press **Calibrate** once and push as hard as is comfortable for 3 seconds; that press
becomes 200 N, and the value is saved in the browser. It needs no packages or permissions.
`--fake` streams synthetic presses for testing on any machine.

Safari also works without the bridge: `python3 -m http.server -d web 8000`, then open
http://localhost:8000/#live.

## Layout

```
northstar/
├── web/                  the demo app (static; open index.html)
│   ├── index.html  styles.css  app.js (replay)  live.js (trackpad)
│   ├── data/sessions.js  generated session data
│   └── audio/*.mp3       generated meal audio
├── scripts/              data pipeline
│   ├── fetch_dataset.py  1. download chewing clips from Kaggle
│   ├── usda_lookup.py    2. nutrition from USDA FoodData Central bulk data
│   ├── analyze_audio.py  3. chew detection and acoustic features
│   ├── train_food_id.py  4. acoustic food-ID model (cross-validated by video)
│   ├── build_sessions.py 5. assemble meals → web/data + web/audio
│   ├── build_all.sh      runs 1–5
│   └── live_server.py    serves the demo and streams Mac trackpad pressure (Dia, Chrome)
├── data/
│   ├── raw/              downloads (gitignored)
│   └── processed/        clips.json, features, model metrics, usda_nutrients.json
└── docs/concept-mockup.html   first concept page (fully simulated)
```

## Rebuild

```bash
export KAGGLE_USERNAME=...  KAGGLE_KEY=...   # or ~/.kaggle/kaggle.json
scripts/build_all.sh                         # PER_CLASS=36 by default
```

Kaggle throttles single-file downloads. 432 clips take about 30 minutes, and the
script retries on its own. The USDA step needs no API key because it uses FDC's
bulk JSON releases.

## Where each number comes from

| Signal | Source |
|---|---|
| Chew audio, chew timing, chews per bite, chew rate | **Real.** Eating Sound Collection clips (Ma et al., Kaggle, public domain, 11,141 clips across 20 foods). Chews are found as peaks in the loudness envelope. |
| Food identity, top-3, confidence | **Real model output.** Logistic regression on log-mel features, 442 clips, 12 foods. Clips are scored by a model that never heard their source video. |
| Calories, protein, carbs, fat, sugar, fiber, sodium, alcohol | **Real.** USDA FoodData Central records (SR Legacy 2018-04, FNDDS 2024-10-31) pinned by FDC ID, with standard portions. Each portion is split across that food's bites. |
| Bite force | Per-food texture reference (N), shaped by each real chew's relative loudness and by the food softening over the bite |
| Temperature, pH, Na⁺, glucose, ethanol | Modeled. Targets come from each food's USDA composition plus reference serving temperature and pH. Levels rise during intake and clear between bites. |

### Food-ID results (acoustic only, tested on unseen videos)

- Single bite: 34% top-1, 62% top-3 (chance is 8%)
- Evidence combined over 3, 5 and 8 bites: 45%, 49% and 54% top-1
- The demo sessions use clips the model identified correctly (a curated demo reel).
  The model card on the page shows the honest overall numbers.

The pitch: acoustics alone gets you a 7× lift over chance. The product combines it
with the chemistry channels (pH 2.5 plus sugar points to cola, ethanol points to beer)
and the phone's context (time, location, past meals).

## pressure/ — Force Touch trackpad pressure reader

A small Swift tool that streams live trackpad pressure to the terminal. See
[pressure/README.md](pressure/README.md). Build with `swiftc -O pressure/pressure.swift -o pressure/pressure`.
