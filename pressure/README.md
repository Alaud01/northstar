# northstar* hackathon

Sat Dec 5, 2026 · DCTRL, 328 W Hastings St, Vancouver · demos at 3:00

## pressure/ — Force Touch trackpad pressure reader

Opens a small window; click and hold inside it and live pressure readings stream to the terminal.

```bash
cd ~/Documents/projects/northstar\*/pressure

./pressure              # two-stage: stage 1 click, stage 2 force click (total 0–2)
./pressure --smooth     # one continuous 0–1 range, no force click

# rebuild after editing
swiftc -O pressure.swift -o pressure

# or run straight from source (slower start)
swift pressure.swift --smooth
```

Output columns: `stage` (0 none / 1 click / 2 force click), `pressure` (0–1 within stage),
`total` (combined reading). On release it prints the peak and sample count.

Notes: readings start after the first physical click; values are relative, not grams;
the window must be focused to receive pressure events.
