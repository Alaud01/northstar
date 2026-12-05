"""Capture review screenshots of the dashboard (desktop + phone, dark + light).

Serves web/ itself on a free port, so it needs no running server.
Usage: uv run --with playwright==1.58.0 python scripts/screenshot.py docs/review/round-1
Set CHROME=/path/to/chrome-headless-shell if Playwright's bundled browser is missing.
"""
from __future__ import annotations

import functools
import glob
import http.server
import os
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = [
    # name, width, height, scheme, hash
    ("desktop-dark-lunch", 1366, 900, "dark", "s=lunch&t=96"),
    ("desktop-light-gamenight", 1366, 900, "light", "s=gamenight&t=150"),
    ("phone-dark-lunch", 390, 844, "dark", "s=lunch&t=96"),
    ("phone-light-dinner", 390, 844, "light", "s=dinner&t=120"),
    ("desktop-dark-start", 1366, 900, "dark", "s=lunch"),
    ("desktop-dark-end-report", 1366, 900, "dark", "s=gamenight&t=999"),
    ("phone-dark-scrolled-viewport", 390, 844, "dark", "s=lunch&t=96|scroll=.grid-2"),
    ("desktop-dark-live", 1366, 900, "dark", "live"),
    ("phone-light-live", 390, 844, "light", "live"),
]


def chrome() -> str | None:
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    hits = sorted(glob.glob(str(Path.home() / ".cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell")))
    return hits[-1] if hits else None


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "docs/review/latest")
    out = out if out.is_absolute() else ROOT / out
    out.mkdir(parents=True, exist_ok=True)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(ROOT / "web"))
    with socketserver.TCPServer(("127.0.0.1", 0), handler) as srv:
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
        errors: list[str] = []
        with sync_playwright() as p:
            exe = chrome()
            browser = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
            for name, w, h, scheme, frag in SHOTS:
                ctx = browser.new_context(viewport={"width": w, "height": h}, color_scheme=scheme,
                                          device_scale_factor=2 if w < 500 else 1,
                                          is_mobile=w < 500, has_touch=w < 500)
                # the page defaults to dark and remembers the visitor's choice in localStorage
                ctx.add_init_script(f"try{{localStorage.setItem('northstar-theme','{scheme}')}}catch(e){{}}")
                page = ctx.new_page()
                page.on("console", lambda m, n=name: m.type == "error" and errors.append(f"{n}: {m.text}"))
                page.on("pageerror", lambda e, n=name: errors.append(f"{n}: {e}"))
                frag, _, scroll = frag.partition("|scroll=")
                page.goto(f"{base}#{frag}")
                page.wait_for_timeout(900)
                if scroll:  # viewport-only shot after scrolling (shows the sticky mini player)
                    page.locator(scroll).first.scroll_into_view_if_needed()
                    page.mouse.wheel(0, 300)
                    page.wait_for_timeout(500)
                page.screenshot(path=str(out / f"{name}.png"), full_page=not scroll)
                ctx.close()
            browser.close()
        srv.shutdown()
    (out / "console.txt").write_text("\n".join(errors) or "no console errors\n")
    print(f"saved {len(SHOTS)} screenshots to {out.relative_to(ROOT)}; console: {len(errors)} errors")


if __name__ == "__main__":
    main()
