#!/usr/bin/env python3
"""Serve the Northstar demo and stream real Mac trackpad pressure to it.

Chromium browsers (Dia, Arc, Chrome) don't give web pages trackpad force; they only report a click.
This script reads each finger on the trackpad through macOS's private MultitouchSupport framework,
which keeps reporting pressure in any app. It serves web/ and streams the readings to the page as
Server-Sent Events at /trackpad. The "Try it live" pad picks them up automatically.

Usage, on the Mac (no packages needed, the system python3 is fine):
    python3 scripts/live_server.py            # then open http://localhost:8000/#live
    python3 scripts/live_server.py --port 9000
    python3 scripts/live_server.py --fake     # synthetic presses, for testing without a Mac
"""
from __future__ import annotations

import argparse
import ctypes
import ctypes.util
import functools
import http.server
import json
import math
import socketserver
import sys
import threading
import time
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
MT_PATH = "/System/Library/PrivateFrameworks/MultitouchSupport.framework/MultitouchSupport"
TOUCHING = {3, 4, 5}   # MTTouchState: make touch, touching, break touch


class MTPoint(ctypes.Structure):
    _fields_ = [("x", ctypes.c_float), ("y", ctypes.c_float)]


class MTVector(ctypes.Structure):
    _fields_ = [("pos", MTPoint), ("vel", MTPoint)]


class MTTouch(ctypes.Structure):
    # layout as used by OpenMultitouchSupport; on Force Touch trackpads `pressure` is the finger's force
    _fields_ = [
        ("frame", ctypes.c_int), ("timestamp", ctypes.c_double),
        ("identifier", ctypes.c_int), ("state", ctypes.c_int), ("finger_id", ctypes.c_int), ("hand_id", ctypes.c_int),
        ("normalized", MTVector), ("total", ctypes.c_float), ("pressure", ctypes.c_float),
        ("angle", ctypes.c_float), ("major_axis", ctypes.c_float), ("minor_axis", ctypes.c_float),
        ("absolute", MTVector), ("field14", ctypes.c_int), ("field15", ctypes.c_int), ("density", ctypes.c_float),
    ]


CALLBACK = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.POINTER(MTTouch), ctypes.c_int, ctypes.c_double, ctypes.c_int)

state = {"n": 0, "pressure": 0.0, "total": 0.0, "density": 0.0, "x": 0.0, "y": 0.0, "src": "none"}
cond = threading.Condition()
seq = 0


def publish(**kv) -> None:
    global seq
    with cond:
        state.update(kv)
        seq += 1
        cond.notify_all()


@CALLBACK
def on_frame(_device, touches, count, _timestamp, _frame):
    best = None
    n = 0
    for i in range(count):
        t = touches[i]
        if t.state not in TOUCHING:
            continue
        n += 1
        if best is None or t.pressure > best.pressure or (t.pressure == best.pressure and t.total > best.total):
            best = t
    if best is None:
        publish(n=0, pressure=0.0, total=0.0, density=0.0)
    else:
        publish(n=n, pressure=round(float(best.pressure), 3), total=round(float(best.total), 4),
                density=round(float(best.density), 4), x=round(best.normalized.pos.x, 4), y=round(best.normalized.pos.y, 4))
    return 0


def start_trackpad() -> bool:
    try:
        mt = ctypes.CDLL(MT_PATH)
    except OSError:
        return False
    cf = ctypes.CDLL(ctypes.util.find_library("CoreFoundation"))
    mt.MTDeviceCreateList.restype = ctypes.c_void_p
    mt.MTRegisterContactFrameCallback.argtypes = [ctypes.c_void_p, CALLBACK]
    mt.MTDeviceStart.argtypes = [ctypes.c_void_p, ctypes.c_int]
    cf.CFArrayGetCount.restype = ctypes.c_long
    cf.CFArrayGetCount.argtypes = [ctypes.c_void_p]
    cf.CFArrayGetValueAtIndex.restype = ctypes.c_void_p
    cf.CFArrayGetValueAtIndex.argtypes = [ctypes.c_void_p, ctypes.c_long]
    devices = mt.MTDeviceCreateList()
    count = cf.CFArrayGetCount(devices) if devices else 0
    for i in range(count):   # built-in trackpad and any Magic Trackpad
        dev = cf.CFArrayGetValueAtIndex(devices, i)
        mt.MTRegisterContactFrameCallback(dev, on_frame)
        mt.MTDeviceStart(dev, 0)
    state["src"] = "trackpad"
    print(f"Reading {count} multitouch device(s).")
    return count > 0


def start_fake() -> None:
    """Synthetic chewing: a press every 0.9 s that rises past a click, for testing anywhere."""
    def run():
        t0 = time.time()
        while True:
            ph = ((time.time() - t0) % 0.9) / 0.9
            p = max(0.0, math.sin(ph * math.pi)) ** 1.5 * 600 if ph < 0.7 else 0.0
            publish(n=1 if p > 0 else 0, pressure=round(p, 2), total=round(p / 400, 3), density=0.0)
            time.sleep(1 / 90)
    state["src"] = "fake"
    threading.Thread(target=run, daemon=True).start()


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if not self.path.startswith("/trackpad"):
            return super().do_GET()
        if state["src"] == "none":
            self.send_error(503, "trackpad not available")
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        last = -1
        try:
            while True:
                with cond:
                    cond.wait_for(lambda: seq != last, timeout=1.0)
                    cur, data = seq, dict(state)
                msg = ": ping\n\n" if cur == last else f"data: {json.dumps(data)}\n\n"
                last = cur
                self.wfile.write(msg.encode())
                self.wfile.flush()
                time.sleep(1 / 90)   # about 90 updates a second is plenty for the gauge
        except (BrokenPipeError, ConnectionResetError):
            return


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--fake", action="store_true", help="synthetic presses instead of the trackpad")
    args = ap.parse_args()
    if args.fake:
        start_fake()
        print("Fake trackpad: a press every 0.9 s.")
    elif not start_trackpad():
        print("No trackpad found (this needs macOS). Serving the page anyway; it will use the browser's input.",
              file=sys.stderr)
    with Server(("127.0.0.1", args.port), functools.partial(Handler, directory=str(WEB))) as srv:
        print(f"Northstar: http://localhost:{args.port}/#live   (Ctrl+C to stop)")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
