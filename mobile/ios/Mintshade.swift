import SwiftUI
import WebKit
import UniformTypeIdentifiers

// Use a dedicated HTTPS origin for cross-device orders. Leave this empty for
// the bundled build. See mobile/README.md for Universal Link configuration.
private enum AppOrigin {
    static let productionHost = ""
    static var bundled: Bool { productionHost.isEmpty }
    static var start: URL {
        if bundled { return URL(string: "mintshade://app/index.html")! }
        precondition(productionHost.count <= 253 &&
                     !productionHost.hasSuffix(".local") &&
                     productionHost.range(of: #"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"#,
                                          options: .regularExpression) != nil, "Invalid checkout host")
        return URL(string: "https://\(productionHost)/")!
    }

    static func trusted(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return parts.scheme == start.scheme && parts.percentEncodedHost == start.host &&
            parts.user == nil && parts.password == nil && parts.port == nil &&
            parts.query == nil && ["/", "/index.html"].contains(parts.percentEncodedPath)
    }

    static func checkout(_ url: URL?) -> URL? {
        guard !bundled, let url, trusted(url),
              let hash = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedFragment,
              hash.utf8.count <= 12004,
              hash.hasPrefix("pay/") || hash.hasPrefix("shop/"),
              hash.range(of: #"^[a-zA-Z0-9_./?=&%+~*-]+$"#, options: .regularExpression) != nil else { return nil }
        return URL(string: start.absoluteString + "#" + hash)
    }
}

@main
struct MintshadeApp: App {
    @Environment(\.scenePhase) private var phase
    @State private var checkout: URL?
    @State private var incoming: URL?

    var body: some Scene {
        WindowGroup {
            WalletView(checkout: checkout, checkoutOpened: { checkout = nil })
                .ignoresSafeArea(.container, edges: .vertical)
                .overlay {
                    if phase != .active {
                        Color(red: 7/255, green: 30/255, blue: 25/255)
                            .ignoresSafeArea()
                            .overlay(Text("Mintshade").font(.title.bold()).foregroundColor(.white))
                    }
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    incoming = AppOrigin.checkout(activity.webpageURL)
                }
                .alert("Open checkout?", isPresented: Binding(
                    get: { incoming != nil },
                    set: { if !$0 { incoming = nil } }
                )) {
                    Button("Open") { checkout = incoming }
                    Button("Stay", role: .cancel) {}
                } message: {
                    Text("Finish signing or saving pending work before leaving your current screen.")
                }
        }
    }
}

struct WalletView: UIViewRepresentable {
    let checkout: URL?
    func makeCoordinator() -> AppContent { AppContent() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        if AppOrigin.bundled {
            configuration.setURLSchemeHandler(context.coordinator, forURLScheme: "mintshade")
        }
        if let script = Bundle.main.url(forResource: "native-export", withExtension: "js"),
           let source = try? String(contentsOf: script, encoding: .utf8) {
            configuration.userContentController.add(context.coordinator, name: "mintshadeExport")
            configuration.userContentController.addUserScript(WKUserScript(
                source: source.replacingOccurrences(of: "__MINTSHADE_NONCE__", with: "wk"),
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 7/255, green: 30/255, blue: 25/255, alpha: 1)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.load(URLRequest(url: AppOrigin.start))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if let checkout {
            web.load(URLRequest(url: checkout))
            DispatchQueue.main.async { self.checkoutOpened() }
        }
    }
    // SwiftUI recreates the representable on scene changes. Consume each
    // accepted link once so coming back from Files cannot reset an invoice.
    var checkoutOpened: () -> Void = {}
}

final class AppContent: NSObject, WKURLSchemeHandler, WKNavigationDelegate, WKUIDelegate,
                        WKScriptMessageHandler, UIDocumentPickerDelegate {
    private var exportDirectory: URL?

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard AppOrigin.bundled, let url = task.request.url, url.host == "app",
              let root = Bundle.main.resourceURL?.appendingPathComponent("dist") else {
            task.didFailWithError(URLError(.badURL)); return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let types = ["mjs":"text/javascript", "js":"text/javascript", "webmanifest":"application/manifest+json",
                     "wasm":"application/wasm", "woff2":"font/woff2"]
        let mime = types[file.pathExtension] ?? UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type":mime, "Access-Control-Allow-Origin":"*"])!)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if AppOrigin.trusted(url) || action.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
        } else {
            if url.scheme == "https", url.user == nil, url.password == nil, url.host != AppOrigin.start.host,
               action.navigationType == .linkActivated { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, let parent = webView.window?.rootViewController else { return }
        let alert = UIAlertController(title: "Unable to open Mintshade", message: "Check your connection and retry.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Retry", style: .default) { [weak webView] _ in
            webView?.reload()
        })
        parent.present(alert, animated: true)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "mintshadeExport", message.frameInfo.isMainFrame,
              let frame = message.frameInfo.request.url, AppOrigin.trusted(frame),
              let page = message.webView?.url, AppOrigin.trusted(page),
              let parent = message.webView?.window?.rootViewController, parent.presentedViewController == nil,
              exportDirectory == nil else { return }
        let names = [
            "application/json": "mintshade-backup.json", "text/csv": "mintshade-ledger.csv",
            "text/plain": "mintshade-document.txt", "application/pdf": "mintshade-document.pdf",
            "image/jpeg": "mintshade-image.jpg", "image/png": "mintshade-image.png",
            "image/webp": "mintshade-image.webp"
        ]
        func failed() {
            let alert = UIAlertController(title: "File not saved", message: "Retry or use the secure web app for large backups.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            parent.present(alert, animated: true)
        }
        guard let raw = message.body as? String, raw.utf8.count < 16*1024*1024 + 128,
              raw.hasPrefix("data:"), let comma = raw.firstIndex(of: ","),
              raw[..<comma].hasSuffix(";base64"),
              let type = raw[..<comma].dropFirst(5).split(separator: ";").first,
              let name = names[String(type)],
              let data = Data(base64Encoded: String(raw[raw.index(after: comma)...])),
              data.count <= 12*1024*1024 else { failed(); return }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = dir.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            exportDirectory = dir
            try data.write(to: file, options: [.atomic, .completeFileProtection])
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            parent.present(picker, animated: true)
        } catch {
            clearExport()
            failed()
        }
    }

    private func clearExport() {
        if let dir = exportDirectory { try? FileManager.default.removeItem(at: dir) }
        exportDirectory = nil
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { clearExport() }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { clearExport() }
}
