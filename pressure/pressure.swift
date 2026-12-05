// pressure.swift — live Force Touch trackpad pressure readings in the terminal.
//
// Run:   swift pressure.swift            (two-stage mode: click, then force click)
//        swift pressure.swift --smooth   (one continuous 0–1 range, no force click)
//
// A small window opens. Click and hold inside it, then press harder/softer.
// Readings stream to this terminal. Close the window or Ctrl-C to quit.

import AppKit

setvbuf(stdout, nil, _IONBF, 0)
let smoothMode = CommandLine.arguments.contains("--smooth")

final class PressureView: NSView {
    private var level: Double = 0      // 0–1 for drawing
    private var peak: Double = 0
    private var samples = 0

    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        peak = 0; samples = 0
        if smoothMode {
            // Continuous pressure with no second (force-click) stage.
            pressureConfiguration = NSPressureConfiguration(pressureBehavior: .primaryGeneric)
        }
        report(event)
    }

    override func pressureChange(with event: NSEvent) { report(event) }

    override func mouseUp(with event: NSEvent) {
        level = 0
        needsDisplay = true
        print("\r\u{1B}[K  released   peak \(fmt(peak))   (\(samples) samples)")
    }

    private func report(_ e: NSEvent) {
        let p = Double(e.pressure)          // 0–1 within the current stage
        let stage = e.stage                 // 0 none, 1 click, 2 force click
        // Combined reading: smooth mode is 0–1; two-stage mode is 0–2 (stage 2 adds 1).
        let total = smoothMode ? p : (stage >= 2 ? 1 + p : p)
        let maxTotal = smoothMode ? 1.0 : 2.0
        peak = max(peak, total)
        samples += 1
        level = total / maxTotal
        needsDisplay = true

        let width = 30
        let filled = Int((level * Double(width)).rounded())
        let bar = String(repeating: "█", count: filled) + String(repeating: "░", count: width - filled)
        let ts = String(format: "%.3f", e.timestamp.truncatingRemainder(dividingBy: 1000))
        print("\r\u{1B}[K  t=\(ts)  stage \(stage)  pressure \(fmt(p))  total \(fmt(total))/\(Int(maxTotal))  \(bar)",
              terminator: "")
    }

    private func fmt(_ v: Double) -> String { String(format: "%.3f", v) }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.windowBackgroundColor.setFill(); bounds.fill()
        let barRect = NSRect(x: 20, y: 20, width: (bounds.width - 40) * level, height: 24)
        NSColor.controlAccentColor.setFill(); NSBezierPath(roundedRect: barRect, xRadius: 6, yRadius: 6).fill()
        let text = smoothMode ? "Click and hold here, then vary pressure" :
                                "Click and hold here — press harder for force click"
        let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 15),
                                                    .foregroundColor: NSColor.labelColor]
        let size = text.size(withAttributes: attrs)
        text.draw(at: NSPoint(x: (bounds.width - size.width) / 2, y: bounds.height / 2), withAttributes: attrs)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) { print("") }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)

let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 260),
                      styleMask: [.titled, .closable, .miniaturizable],
                      backing: .buffered, defer: false)
window.title = "Trackpad Pressure"
window.contentView = PressureView()
window.center()
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)

print("Mode: \(smoothMode ? "smooth (0–1, no force click)" : "two-stage (stage 1 click, stage 2 force click)")")
print("Click and hold inside the window. Ctrl-C or close the window to quit.\n")
app.run()
