import AppKit

final class PrismaLauncher: NSObject, NSApplicationDelegate {
    private var launcher: Process?
    private var quitting = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        launch()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        launch()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let launcher, launcher.isRunning else { return .terminateNow }
        quitting = true
        launcher.terminate()
        return .terminateLater
    }

    private func launch() {
        guard let root = Bundle.main.resourceURL else { return }
        let process = Process()
        process.executableURL = root.appendingPathComponent("node/node")
        process.arguments = [root.appendingPathComponent("desktop/launch.mjs").path]
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "NODE_OPTIONS")
        environment.removeValue(forKey: "NODE_PATH")
        process.environment = environment
        let primary = launcher == nil
        if primary { launcher = process }
        process.terminationHandler = { process in
            DispatchQueue.main.async {
                if self.quitting && primary {
                    NSApp.reply(toApplicationShouldTerminate: true)
                    return
                }
                if process.terminationStatus != 0 { self.showError() }
                if primary {
                    self.launcher = nil
                    NSApp.terminate(nil)
                }
            }
        }
        do {
            try process.run()
        } catch {
            if primary { launcher = nil }
            showError()
            if primary { NSApp.terminate(nil) }
        }
    }

    private func showError() {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "PRISMA n’a pas pu démarrer"
        alert.informativeText = "Réessaie dans quelques instants. Si le problème persiste, redémarre le Mac, puis rouvre PRISMA."
        alert.runModal()
    }
}

let application = NSApplication.shared
let delegate = PrismaLauncher()
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
