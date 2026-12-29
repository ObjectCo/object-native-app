import Cocoa
import QuartzCore

final class PassThroughLabel: NSTextField {
    override func hitTest(_ point: NSPoint) -> NSView? { return nil }
}

final class PassThroughView: NSView {
    override func hitTest(_ point: NSPoint) -> NSView? { return nil }
}

final class BannerCardView: NSView {
    var onCardClick: (() -> Void)?
    override func mouseDown(with event: NSEvent) {
        onCardClick?()
    }
    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .pointingHand)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var panel: NSPanel!
    var clickEndpoint: String = "http://127.0.0.1:4782/api/open-monitor"
    var autoCloseSec: Double = 14.0

    func makeLabel(_ text: String, frame: NSRect, font: NSFont, color: NSColor, lines: Int = 1) -> PassThroughLabel {
        let lbl = PassThroughLabel(frame: frame)
        lbl.stringValue = text
        lbl.font = font
        lbl.textColor = color
        lbl.isBezeled = false
        lbl.drawsBackground = false
        lbl.isEditable = false
        lbl.isSelectable = false
        if lines > 1 {
            lbl.usesSingleLineMode = false
            lbl.maximumNumberOfLines = lines
            lbl.lineBreakMode = .byTruncatingTail
            lbl.cell?.wraps = true
        } else {
            lbl.usesSingleLineMode = true
            lbl.lineBreakMode = .byTruncatingTail
        }
        return lbl
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let args = CommandLine.arguments
        let titleText = args.count > 1 ? args[1] : "[매니저 호출] 방문 고객사"
        let bodyText = args.count > 2 ? args[2] : "새로운 호출이 도착했습니다. 클릭하면 화면으로 이동합니다."
        if args.count > 3 && !args[3].isEmpty { clickEndpoint = args[3] }
        let slotIdx = args.count > 4 ? (Int(args[4]) ?? 0) : 0
        if args.count > 5, let d = Double(args[5]), d > 0 { autoCloseSec = d }

        let mouseLoc = NSEvent.mouseLocation
        let activeScreen = NSScreen.screens.first(where: { NSMouseInRect(mouseLoc, $0.frame, false) }) ?? NSScreen.main ?? NSScreen.screens.first
        guard let screen = activeScreen else { NSApp.terminate(nil); return }

        let visible = screen.visibleFrame
        let W: CGFloat = 368
        let H: CGFloat = 104
        let endX = visible.maxX - W - 16
        let endY = visible.maxY - H - 14 - CGFloat(slotIdx * 114)
        let startFrame = NSRect(x: visible.maxX + 24, y: endY, width: W, height: H)
        let endFrame = NSRect(x: endX, y: endY, width: W, height: H)

        panel = NSPanel(
            contentRect: startFrame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true

        let card = BannerCardView(frame: NSRect(x: 0, y: 0, width: W, height: H))
        card.wantsLayer = true
        card.layer?.backgroundColor = NSColor.white.cgColor
        card.layer?.cornerRadius = 13
        card.layer?.borderWidth = 1.2
        card.layer?.borderColor = NSColor(calibratedRed: 0.996, green: 0.843, blue: 0.667, alpha: 1.0).cgColor
        card.layer?.masksToBounds = true

        card.onCardClick = { [weak self] in
            guard let self = self else { return }
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
            p.arguments = ["-s", "-X", "POST", self.clickEndpoint]
            try? p.run()
            p.waitUntilExit()
            NSApp.terminate(nil)
        }

        let accent = PassThroughView(frame: NSRect(x: 0, y: 0, width: 5, height: H))
        accent.wantsLayer = true
        accent.layer?.backgroundColor = NSColor(calibratedRed: 0.976, green: 0.451, blue: 0.086, alpha: 1.0).cgColor
        card.addSubview(accent)

        let dot = PassThroughView(frame: NSRect(x: 16, y: H - 24, width: 7, height: 7))
        dot.wantsLayer = true
        dot.layer?.backgroundColor = NSColor(calibratedRed: 0.976, green: 0.451, blue: 0.086, alpha: 1.0).cgColor
        dot.layer?.cornerRadius = 3.5
        card.addSubview(dot)

        let brandLbl = makeLabel(
            "object.tex",
            frame: NSRect(x: 28, y: H - 29, width: 90, height: 18),
            font: NSFont.systemFont(ofSize: 12, weight: .black),
            color: NSColor.black
        )
        card.addSubview(brandLbl)

        let hintLbl = makeLabel(
            "클릭하여 상황판으로 이동 →",
            frame: NSRect(x: W - 188, y: H - 28, width: 150, height: 16),
            font: NSFont.systemFont(ofSize: 11, weight: .bold),
            color: NSColor(calibratedRed: 0.918, green: 0.345, blue: 0.047, alpha: 1.0)
        )
        hintLbl.alignment = .right
        card.addSubview(hintLbl)

        let closeBtn = NSButton(frame: NSRect(x: W - 32, y: H - 31, width: 22, height: 22))
        closeBtn.title = "✕"
        closeBtn.bezelStyle = .inline
        closeBtn.isBordered = false
        closeBtn.font = NSFont.systemFont(ofSize: 12, weight: .bold)
        closeBtn.contentTintColor = NSColor(calibratedWhite: 0.45, alpha: 1.0)
        closeBtn.target = self
        closeBtn.action = #selector(closeTapped)
        card.addSubview(closeBtn)

        let titleLbl = makeLabel(
            titleText,
            frame: NSRect(x: 16, y: 44, width: W - 30, height: 21),
            font: NSFont.systemFont(ofSize: 13.5, weight: .bold),
            color: NSColor(calibratedRed: 0.067, green: 0.094, blue: 0.153, alpha: 1.0)
        )
        card.addSubview(titleLbl)

        let bodyLbl = makeLabel(
            bodyText.replacingOccurrences(of: "\n", with: " · "),
            frame: NSRect(x: 16, y: 10, width: W - 30, height: 32),
            font: NSFont.systemFont(ofSize: 12, weight: .medium),
            color: NSColor(calibratedRed: 0.29, green: 0.333, blue: 0.388, alpha: 1.0),
            lines: 2
        )
        card.addSubview(bodyLbl)

        panel.contentView = card
        panel.orderFrontRegardless()

        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.22
            ctx.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().setFrame(endFrame, display: true)
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + autoCloseSec) {
            NSApp.terminate(nil)
        }
    }

    @objc func closeTapped() {
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
