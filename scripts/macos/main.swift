import AppKit

// The Rust server owns the listener. Only terminate the child we started.
final class Launcher: NSObject, NSApplicationDelegate {
    private var item: NSStatusItem!
    private let child = Process()
    private let pipe = Pipe()
    private let home = URL(string: "http://127.0.0.1:7391")!
    private let data = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Pulse RN", isDirectory: true)
    private var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.image = NSImage(systemSymbolName: "waveform.path.ecg", accessibilityDescription: "Pulse RN")
        item.button?.toolTip = "Pulse RN"
        let menu = NSMenu()
        for (name, action) in [("Open Pulse RN", #selector(openInspector)),
                               ("Show SDK and examples", #selector(openResources)),
                               ("Show data folder", #selector(openData))] {
            menu.addItem(withTitle: name, action: action, keyEquivalent: "").target = self
        }
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit Pulse RN", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu

        do {
            try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
            child.executableURL = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("pulse-rn")
            child.currentDirectoryURL = data
            child.environment = ProcessInfo.processInfo.environment.merging([
                "PULSE_DB": data.appendingPathComponent("pulse.sqlite").path, "PULSE_PORT": "7391"
            ]) { _, bundled in bundled }
            child.standardOutput = pipe
            pipe.fileHandleForReading.readabilityHandler = { handle in
                let bytes = handle.availableData
                handle.readabilityHandler = nil
                if !bytes.isEmpty {
                    DispatchQueue.main.async {
                        self.ready = true
                        self.openInspector()
                    }
                }
            }
            child.terminationHandler = { _ in
                DispatchQueue.main.async {
                    if self.ready { self.fail("The inspector stopped. Reopen Pulse RN to start a new session.") }
                    else { self.checkRunningInstance() }
                }
            }
            try child.run()
        } catch { fail(error.localizedDescription) }
    }

    private func checkRunningInstance() {
        let request = URLRequest(url: home.appendingPathComponent("api/v1/sessions"), timeoutInterval: 2)
        URLSession.shared.dataTask(with: request) { bytes, response, _ in
            let sessions = bytes.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [[String: Any]] }
            let existing = (response as? HTTPURLResponse)?.statusCode == 200 &&
                sessions?.contains(where: { $0["id"] as? String == "demo-a" }) == true
            DispatchQueue.main.async {
                if existing { self.openInspector(); NSApp.terminate(nil) }
                else { self.fail("Check that port 7391 is free and the data folder is writable.") }
            }
        }.resume()
    }
    private func fail(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "Pulse RN could not run"
        alert.informativeText = message
        alert.runModal()
        NSApp.terminate(nil)
    }
    @objc func openInspector() { NSWorkspace.shared.open(home) }
    @objc func openResources() { NSWorkspace.shared.open(Bundle.main.resourceURL!.appendingPathComponent("Toolkit")) }
    @objc func openData() { NSWorkspace.shared.open(data) }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if ready { openInspector() }
        return false
    }
    func applicationWillTerminate(_ notification: Notification) {
        child.terminationHandler = nil
        if child.isRunning { child.terminate() }
    }
}

let launcher = Launcher()
NSApplication.shared.delegate = launcher
NSApplication.shared.run()
