// Opens a page in Safari's engine and measures whether its main thread ever stops answering (#151).
//
// The web app's synchronous database calls hold the main thread in a busy wait, and in WebKit a
// database file that grows past its granted capacity needs the main thread to get more: the two
// waited on each other for 15 s at a time. Chromium never shows it, so it is checked here, in the
// system WebKit that Safari uses, through a WKWebView. Nothing to download; macOS and Xcode only.
//
//   swiftc -O -o /tmp/ponor-webkit scripts/web/webkit/harness.swift
//   npm run web:export && node scripts/web/serve.mjs            # the app at localhost:8090
//   /tmp/ponor-webkit http://localhost:8090/ 90 /tmp/s1.json    # a first launch, as a guest
//   node scripts/web/webkit/report.mjs /tmp/s1.json
//
// Run it from the repository's root: it injects `scripts/web/webkit/probe.js` into the page at its
// start. Every run gets a new, never-used website data store, deleted at the end. To run a later
// session on the same store, give the runs one `STORE_ID=<uuid>` and `KEEP=1` on all but the last.
// `RELOAD_AT=5,12` reloads the page at those seconds.
//
// What it measures from outside: every 250 ms it asks the page to evaluate `1` and times the answer,
// which is how long a click or a keystroke would wait. `report.mjs` prints that, and what the probe
// saw inside: each synchronous database call, the ones that never answered, and the RPC calls.
//
// The same harness runs the minimal reproduction in `mini/` (see `mini/server.mjs`).
import AppKit
import WebKit

let args = CommandLine.arguments
guard args.count >= 4, URL(string: args[1]) != nil, Double(args[2]) != nil else {
  FileHandle.standardError.write("usage: harness <url> <seconds> <out.json>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(string: args[1])!
let seconds = Double(args[2])!
let outPath = args[3]
let env = ProcessInfo.processInfo.environment
let probe = try! String(contentsOfFile: env["PROBE"] ?? "scripts/web/webkit/probe.js", encoding: .utf8)

final class Runner: NSObject {
  let storeId = env["STORE_ID"].flatMap(UUID.init(uuidString:)) ?? UUID()
  var web: WKWebView!
  var window: NSWindow!
  var t0 = Date()
  var latencies: [[Double]] = []  // [seconds since load, ms the page took to answer]
  var reloads: [Double] = []
  var inFlight = false
  var inFlightSince = Date()

  func start() {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = WKWebsiteDataStore(forIdentifier: storeId)
    config.userContentController.addUserScript(
      WKUserScript(source: probe, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 430, height: 860), configuration: config)
    web.isInspectable = true
    // A visible window: WebKit slows the timers of a page it thinks nobody sees.
    window = NSWindow(contentRect: NSRect(x: 40, y: 80, width: 430, height: 860),
                      styleMask: [.titled], backing: .buffered, defer: false)
    window.title = "Ponor · WebKit check"
    window.contentView = web
    window.level = .floating
    window.orderFrontRegardless()
    t0 = Date()
    web.load(URLRequest(url: url))

    Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in self.tick() }
    for at in (env["RELOAD_AT"] ?? "").split(separator: ",").compactMap({ Double($0) }) {
      DispatchQueue.main.asyncAfter(deadline: .now() + at) {
        self.reloads.append(Date().timeIntervalSince(self.t0))
        self.web.reload()
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { self.finish() }
  }

  func tick() {
    if inFlight { return }
    inFlight = true
    let sent = Date()
    inFlightSince = sent
    web.evaluateJavaScript("1") { _, _ in
      self.latencies.append([sent.timeIntervalSince(self.t0), Date().timeIntervalSince(sent) * 1000])
      self.inFlight = false
    }
  }

  func finish() {
    let read = "JSON.stringify(Object.assign({}, window.__probe, { finalText: document.body.innerText.slice(0, 300) }))"
    web.evaluateJavaScript(read) { result, error in
      var out: [String: Any] = ["inputLatency": self.latencies, "reloads": self.reloads]
      if let text = result as? String, let data = text.data(using: .utf8),
         let page = try? JSONSerialization.jsonObject(with: data) { out["page"] = page }
      if let error { out["error"] = String(describing: error) }
      if self.inFlight { out["stillWaitingMs"] = Date().timeIntervalSince(self.inFlightSince) * 1000 }
      let data = try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted])
      try! data.write(to: URL(fileURLWithPath: outPath))
      self.window.orderOut(nil)
      self.web = nil
      if env["KEEP"] == "1" { exit(0) }
      WKWebsiteDataStore.remove(forIdentifier: self.storeId) { _ in exit(0) }
      DispatchQueue.main.asyncAfter(deadline: .now() + 5) { exit(0) }
    }
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let runner = Runner()
runner.start()
app.run()
