"""Build docs/review/before-after.html: side-by-side crops of the original dashboard vs the current one.

"Before" crops come from the saved round-0 (original) and round-1 screenshots; "after" shots are captured
live from web/ with Playwright. Usage:
  uv run --with playwright==1.58.0 --with pillow python scripts/before_after.py
"""
from __future__ import annotations

import functools
import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from screenshot import chrome  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
REV = ROOT / "docs/review"
OUT = REV / "before-after"
R0 = REV / "round-0-original/desktop-dark-gamenight.png"
R1_PHONE = REV / "round-1/phone-dark-lunch.png"

# (key, title, what changed, before (file, crop box), after (viewport w, h, scheme, hash, selector or None for viewport))
PAIRS = [
    ("first", "First impression",
     ["A plain-language headline and intro say what the product is and that this is a replay.",
      "One lemon play button, the food being eaten, and calories so far are the three things you see first.",
      "Sensor jargon in the header (“Molar 36 connected”, battery) replaced by a quiet “Replay mode” chip."],
     (R0, (0, 0, 1280, 610)), (1366, 760, "dark", "s=lunch&t=96", None)),
    ("recog", "Food recognition",
     ["“DETECTED · running match 37%” became a confidence label plus the model’s own scores.",
      "Evidence builds up over bites, so the guess settles instead of flickering.",
      "The actual food and its USDA record are shown separately from what the model heard."],
     (R0, (903, 88, 1244, 355)), (1366, 900, "dark", "s=lunch&t=96", ".area-recog")),
    ("tiles", "Sensor readings in plain words",
     ["“Oral pH 5.78 / Glucose 3.7 mmol/L / Ethanol 0.93 % v/v” became Acidity, Sweetness, Alcohol.",
      "Each tile has a one-word status chip; only enamel risk uses the lemon alert colour.",
      "Modelled readings are labelled as modelled."],
     (R0, (50, 430, 875, 602)), (1366, 900, "dark", "s=lunch&t=96", "#tiles")),
    ("log", "Bite log",
     ["A ten-column spreadsheet became a short, scannable list: food, bite number, calories.",
      "Details sit on a second muted line; only the latest 5 show, with “Show all”."],
     (R0, (36, 1333, 634, 1880)), (1366, 900, "dark", "s=gamenight&t=150", "section[aria-label='Bite log']")),
    ("report", "Meal report",
     ["Hidden until the meal ends, so it no longer spoils the replay (a live “so far” summary waits there instead).",
      "Findings are written as plain sentences with one alert colour; goals like protein are not flagged."],
     (R0, (645, 1333, 1244, 1880)), (1366, 900, "dark", "s=gamenight&t=999", "#reportCard")),
    ("phone", "Phone",
     ["All three meals fit in one row; food recognition sits right under the player.",
      "Readings collapse to the four most useful tiles, with “Show all”.",
      "A sticky mini-player keeps play, seek and calories in reach while scrolling."],
     (R1_PHONE, (0, 0, 780, 1688)), (390, 844, "dark", "s=lunch&t=96", None)),
]


def capture(pairs) -> None:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(ROOT / "web"))
    with socketserver.TCPServer(("127.0.0.1", 0), handler) as srv:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
        with sync_playwright() as p:
            exe = chrome()
            browser = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
            for key, _, _, _, (w, h, scheme, frag, sel) in pairs:
                phone = w < 500
                ctx = browser.new_context(viewport={"width": w, "height": h}, color_scheme=scheme,
                                          device_scale_factor=2 if phone else 1, is_mobile=phone, has_touch=phone)
                page = ctx.new_page()
                page.goto(f"{base}#{frag}")
                page.wait_for_timeout(900)
                if sel:  # keep the sticky header from shifting or covering element shots
                    page.add_style_tag(content=".nav{position:static!important}#mini{display:none!important}")
                    page.wait_for_timeout(200)
                path = str(OUT / f"{key}-after.png")
                if sel:
                    page.locator(sel).first.screenshot(path=path)
                else:
                    page.screenshot(path=path)
                ctx.close()
            browser.close()
        srv.shutdown()


def scores() -> dict:
    out = {}
    for who in ("opus", "gpt"):
        rows = []
        for line in (REV / f"history-{who}.md").read_text().splitlines():
            if line.startswith("## Round ") and "overall" in line:
                rows.append(float(line.rsplit(" ", 1)[1]))
        out[who] = rows
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for key, _, _, (src, box), _ in PAIRS:
        Image.open(src).crop(box).save(OUT / f"{key}-before.png")
    capture(PAIRS)
    sc = scores()
    n = max(len(sc["opus"]), len(sc["gpt"]))
    rows = "".join(
        f"<tr><th>Round {i + 1}</th><td>{sc['opus'][i]:.2f}</td><td>{sc['gpt'][i]:.2f}</td></tr>"
        for i in range(n) if i < len(sc["opus"]) and i < len(sc["gpt"]))
    sections = []
    for key, title, notes, (src, _), _ in PAIRS:
        before_label = "Original" if "round-0" in str(src) else "Round 1 (first phone pass)"
        li = "".join(f"<li>{x}</li>" for x in notes)
        sections.append(f"""
<section>
  <h2>{title}</h2>
  <ul class="notes">{li}</ul>
  <div class="pair{' phone' if key == 'phone' else ''}">
    <figure><figcaption>Before · {before_label}</figcaption><img src="before-after/{key}-before.png" alt="{title}, before"></figure>
    <figure><figcaption>After</figcaption><img src="before-after/{key}-after.png" alt="{title}, after"></figure>
  </div>
</section>""")
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Northstar redesign</title>
<style>
:root{{--bg:#040A17;--bg2:#0A1630;--text:#EAF4FF;--muted:#8EA3C4;--primary:#7FD8FF;--outline:rgba(127,216,255,.22);--hair:rgba(127,216,255,.10)}}
@media (prefers-color-scheme: light){{:root{{--bg:#EEF4FA;--bg2:#DFEAF6;--text:#071430;--muted:#4B5F80;--primary:#0A86C8;--outline:rgba(14,120,190,.22);--hair:rgba(14,120,190,.12)}}}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
main{{max-width:1240px;margin:0 auto;padding:28px 16px 56px}}
h1{{font-size:28px;font-weight:600;letter-spacing:-.02em;margin:0 0 6px}}
.lede{{color:var(--muted);margin:0 0 20px;max-width:760px}}
table{{border-collapse:collapse;font-variant-numeric:tabular-nums;margin-bottom:8px}}
th,td{{padding:6px 18px 6px 0;text-align:left;border-bottom:1px solid var(--hair)}}
thead th{{color:var(--muted);font-weight:500;font-size:13px}}
tbody th{{font-weight:500}}
td{{font-weight:600}}
section{{border-top:1px solid var(--outline);padding-top:22px;margin-top:28px}}
h2{{font-size:19px;font-weight:600;margin:0 0 6px}}
.notes{{color:var(--muted);margin:0 0 16px;padding-left:20px}}
.pair{{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}}
.pair.phone{{grid-template-columns:repeat(2,minmax(0,360px))}}
figure{{margin:0;min-width:0}}
figcaption{{font-size:13px;font-weight:600;color:var(--muted);margin-bottom:8px}}
img{{display:block;width:100%;height:auto;border:1px solid var(--outline);border-radius:12px}}
@media (max-width:760px){{.pair,.pair.phone{{grid-template-columns:1fr}}}}
</style></head><body><main>
<h1>Northstar dashboard: before and after</h1>
<p class="lede">The redesign went through rounds of independent UI/UX review by two models. Each reviewer saw only its own past scores and issues. Below: review scores, then six of the biggest changes side by side.</p>
<table><thead><tr><th></th><th>Claude Opus 5.5</th><th>GPT 6.2 Sol</th></tr></thead><tbody>{rows}</tbody></table>
{''.join(sections)}
</main></body></html>"""
    (REV / "before-after.html").write_text(html)
    print("wrote", (REV / "before-after.html").relative_to(ROOT), json.dumps(sc))


if __name__ == "__main__":
    main()
