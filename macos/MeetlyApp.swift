import AppKit
import Foundation
import Security
import ServiceManagement
import UserNotifications
import WebKit

@main
final class MeetlyApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate,
                       WKNavigationDelegate, WKDownloadDelegate, WKScriptMessageHandler,
                       UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var visualWindow: NSWindow?
    private var visualWebView: WKWebView?
    private let keychainService = "com.pierrondi.meetly.local"
    private let keychainAccount = "deepseek-api-key"
    private var server: Process?
    private let instanceID = UUID().uuidString
    private let address = URL(string: "http://127.0.0.1:5289/")!
    private let readiness = URL(string: "http://127.0.0.1:5289/api/native-ready")!
    private var resources: URL { Bundle.main.resourceURL! }
    private var helpers: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers") }
    private var terminating = false
    private var terminationSignal: DispatchSourceSignal?
    /// O que a página informa pela ponte `state`: decide se fechar perde uma reunião.
    private struct MeetingState {
        var capturing = false
        var entries = 0
        /// Captura automática ligada: fechar o app também desliga a detecção de chamadas.
        var automatic = false
        var needsConfirmation: Bool { capturing || entries > 0 }
        var needsWarning: Bool { needsConfirmation || automatic }
    }
    private var meeting = MeetingState()
    private var endConfirmed = false
    private var confirmingEnd = false
    private var downloadsInFlight: [ObjectIdentifier: WKDownload] = [:]
    private var downloadTargets: [ObjectIdentifier: URL] = [:]
    /// Destino provisório de cada download: o arquivo do usuário só é trocado quando a transferência termina.
    private var downloadTemps: [ObjectIdentifier: URL] = [:]
    private let zoomKey = "DeixaPageZoom"
    private let uiLangKey = "DeixaUiLang"
    private var isPortuguese: Bool {
        if let saved = UserDefaults.standard.string(forKey: uiLangKey) {
            return saved.lowercased().hasPrefix("pt")
        }
        return (Locale.preferredLanguages.first ?? "en").lowercased().hasPrefix("pt")
    }
    private func loc(_ pt: String, _ en: String) -> String { isPortuguese ? pt : en }
    /// Só a página da Deixa local em carga conta: erro depois de aberta (download, por exemplo) não vira tela de falha.
    private var appLoaded = false
    private let retryScheme = "deixa-retry"
    /// Fundo da janela e da página: segue o tema do sistema (mesmos valores de fundo do DESIGN.md).
    private let themeBackground = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            ? NSColor(srgbRed: 0x09 / 255, green: 0x0b / 255, blue: 0x10 / 255, alpha: 1)
            : NSColor(srgbRed: 0xf4 / 255, green: 0xf5 / 255, blue: 0xf8 / 255, alpha: 1)
    }

    static func main() {
        let app = NSApplication.shared
        let delegate = MeetlyApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
        _ = delegate
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        // Pedido do sistema (ex.: desligar o Mac) nunca fica preso numa confirmação.
        source.setEventHandler { [weak self] in self?.endConfirmed = true; NSApp.terminate(nil) }
        source.resume()
        terminationSignal = source
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(self, name: "deixa")
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.underPageBackgroundColor = themeBackground
        let savedZoom = UserDefaults.standard.double(forKey: zoomKey)
        if savedZoom > 0 { webView.pageZoom = CGFloat(min(3.0, max(0.5, savedZoom))) }
        makeMenu()
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "Deixa"
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 375, height: 480)
        window.contentView = webView
        window.backgroundColor = themeBackground
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("DeixaMain")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        if Bundle.main.bundleIdentifier != nil {
            UNUserNotificationCenter.current().delegate = self
        }
        if isPortuguese {
            showStartupPage(title: "Iniciando a Deixa…", detail: "Preparando a transcrição local. Isso leva alguns segundos.", retry: false)
        } else {
            showStartupPage(title: "Starting Deixa…", detail: "Preparing local transcription. This takes a few seconds.", retry: false)
        }
        startServer()
    }

    private func makeMenu() {
        let bar = NSMenu()
        bar.addItem(submenu(title: "Deixa") { menu in
            menu.addItem(withTitle: loc("Sobre a Deixa", "About Deixa"), action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            menu.addItem(.separator())
            menu.addItem(withTitle: loc("Abrir com o Mac", "Open at Login"), action: #selector(enableLogin), keyEquivalent: "")
            menu.addItem(withTitle: loc("Não abrir com o Mac", "Don't Open at Login"), action: #selector(disableLogin), keyEquivalent: "")
            menu.addItem(.separator())
            menu.addItem(withTitle: loc("Chave DeepSeek (Keychain)…", "DeepSeek API Key (Keychain)…"), action: #selector(configureDeepSeekKey), keyEquivalent: "")
            menu.addItem(.separator())
            menu.addItem(withTitle: loc("Encerrar Deixa", "Quit Deixa"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        })
        // Alvo nil: a cadeia de respostas leva a ação ao campo ou à página que tem o foco.
        bar.addItem(submenu(title: loc("Editar", "Edit")) { menu in
            menu.addItem(withTitle: loc("Desfazer", "Undo"), action: Selector(("undo:")), keyEquivalent: "z")
            let redo = menu.addItem(withTitle: loc("Refazer", "Redo"), action: Selector(("redo:")), keyEquivalent: "z")
            redo.keyEquivalentModifierMask = [.command, .shift]
            menu.addItem(.separator())
            menu.addItem(withTitle: loc("Recortar", "Cut"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            menu.addItem(withTitle: loc("Copiar", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            menu.addItem(withTitle: loc("Colar", "Paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            menu.addItem(withTitle: loc("Selecionar tudo", "Select All"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        })
        bar.addItem(submenu(title: loc("Visualizar", "View")) { menu in
            // Padrão documentado: item visível em ⌘= e alternativo em ⇧⌘= (que é ⌘+ no teclado americano).
            let zoomInItem = menu.addItem(withTitle: loc("Aumentar", "Zoom In"), action: #selector(zoomIn), keyEquivalent: "=")
            zoomInItem.target = self
            let zoomInShift = menu.addItem(withTitle: loc("Aumentar", "Zoom In"), action: #selector(zoomIn), keyEquivalent: "=")
            zoomInShift.keyEquivalentModifierMask = [.command, .shift]
            zoomInShift.isAlternate = true
            zoomInShift.target = self
            menu.addItem(withTitle: loc("Diminuir", "Zoom Out"), action: #selector(zoomOut), keyEquivalent: "-").target = self
            menu.addItem(withTitle: loc("Tamanho real", "Actual Size"), action: #selector(zoomReset), keyEquivalent: "0").target = self
        })
        let windowItem = submenu(title: loc("Janela", "Window")) { menu in
            menu.addItem(withTitle: loc("Minimizar", "Minimize"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            menu.addItem(withTitle: loc("Fechar", "Close"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }
        bar.addItem(windowItem)
        let helpItem = submenu(title: loc("Ajuda", "Help")) { menu in
            menu.addItem(withTitle: loc("Abrir no GitHub (MIT)", "Open on GitHub (MIT)"), action: #selector(openGitHubRepo), keyEquivalent: "").target = self
            menu.addItem(withTitle: loc("Reportar problema (Issue)", "Report an Issue"), action: #selector(openGitHubIssues), keyEquivalent: "").target = self
        }
        bar.addItem(helpItem)
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windowItem.submenu
        NSApp.helpMenu = helpItem.submenu
    }

    private func submenu(title: String, build: (NSMenu) -> Void) -> NSMenuItem {
        let item = NSMenuItem()
        let menu = NSMenu(title: title)
        build(menu)
        item.submenu = menu
        return item
    }

    @objc private func zoomIn() { setZoom(webView.pageZoom + 0.1) }
    @objc private func zoomOut() { setZoom(webView.pageZoom - 0.1) }
    @objc private func zoomReset() { setZoom(1.0) }

    private func setZoom(_ value: CGFloat) {
        let zoom = min(3.0, max(0.5, (value * 10).rounded() / 10))
        webView.pageZoom = zoom
        UserDefaults.standard.set(Double(zoom), forKey: zoomKey)
    }

    @objc private func enableLogin() {
        do { try SMAppService.mainApp.register() }
        catch { showError("Não foi possível ativar a abertura com o Mac: \(error.localizedDescription)") }
    }

    @objc private func disableLogin() {
        do { try SMAppService.mainApp.unregister() }
        catch { showError("Não foi possível alterar a abertura com o Mac: \(error.localizedDescription)") }
    }

    @objc private func openGitHubRepo() {
        if let url = URL(string: "https://github.com/paulopierrondi/deixa") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func openGitHubIssues() {
        if let url = URL(string: "https://github.com/paulopierrondi/deixa/issues/new/choose") {
            NSWorkspace.shared.open(url)
        }
    }

    // MARK: - Keychain (chave DeepSeek somente em memoria, nunca em disco)

    private func readDeepSeekKey() -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data,
              let key = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !key.isEmpty else { return nil }
        return key
    }

    private func saveDeepSeekKey(_ key: String) -> OSStatus {
        let data = Data(key.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
        ]
        SecItemDelete(query as CFDictionary)
        var attrs = query
        attrs[kSecValueData as String] = data
        return SecItemAdd(attrs as CFDictionary, nil)
    }

    private func deleteDeepSeekKey() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
        ]
        SecItemDelete(query as CFDictionary)
    }

    @objc private func configureDeepSeekKey() {
        let hasKey = readDeepSeekKey() != nil
        let alert = NSAlert()
        alert.messageText = "Chave da API DeepSeek (Keychain)"
        alert.informativeText = hasKey
            ? "Já existe uma chave salva no Keychain do macOS. Cole uma nova para substituir ou remova a atual. A chave só é usada em sessões públicas confirmadas."
            : "Cole sua chave da API DeepSeek para salvar no Keychain do macOS. Nada é gravado em arquivo de texto e ela só é usada em sessões públicas confirmadas."
        let input = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 340, height: 24))
        input.placeholderString = "sk-..."
        alert.accessoryView = input
        alert.addButton(withTitle: "Salvar no Keychain")
        if hasKey { alert.addButton(withTitle: "Remover chave") }
        alert.addButton(withTitle: "Cancelar")
        let response = alert.runModal()
        if response == .alertFirstButtonReturn {
            let trimmed = input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { showNotice("Nenhuma chave informada."); return }
            let status = saveDeepSeekKey(trimmed)
            guard status == errSecSuccess else { showNotice("Não foi possível salvar no Keychain (código \(status))."); return }
            showNotice("Chave salva no Keychain. Reabra a Deixa para aplicar na próxima sessão.")
        } else if hasKey && response == .alertSecondButtonReturn {
            deleteDeepSeekKey()
            showNotice("Chave removida do Keychain. Reabra a Deixa para aplicar.")
        }
    }

    private func startServer() {
        let node = helpers.appendingPathComponent("node")
        let script = resources.appendingPathComponent("app/src/native-server.js")
        guard FileManager.default.isExecutableFile(atPath: node.path),
              FileManager.default.fileExists(atPath: script.path) else {
            failStartup("O Node ou os arquivos locais da Deixa não foram encontrados.")
            return
        }
        let child = Process()
        child.executableURL = node
        child.arguments = [script.path]
        child.currentDirectoryURL = resources.appendingPathComponent("app")
        var env = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin", "MEETLY_BUNDLE_RESOURCES": resources.path,
                   "MEETLY_INSTANCE_ID": instanceID,
                   "MEETLY_UI_LANG": isPortuguese ? "pt-BR" : "en",
                   "MEETLY_PARENT_PID": String(ProcessInfo.processInfo.processIdentifier)]
        if let deepSeekKey = readDeepSeekKey() { env["DEEPSEEK_API_KEY"] = deepSeekKey }
        child.environment = env
        child.standardOutput = FileHandle.nullDevice
        child.standardError = FileHandle.nullDevice
        child.terminationHandler = { [weak self, weak child] _ in
            DispatchQueue.main.async {
                // Só vale para o processo atual: um servidor já substituído ou encerrado de propósito não gera falha.
                guard let self, !self.terminating, let child, self.server === child else { return }
                self.failStartup("O processo local encerrou. Tente de novo; se persistir, encerre e abra a Deixa.")
            }
        }
        do { try child.run(); server = child; waitForServer(attempt: 0) }
        catch { failStartup("Não foi possível iniciar a Deixa: \(error.localizedDescription)") }
    }

    /// Falha de início ou queda do servidor: a página mostra o motivo e oferece nova tentativa (sem alerta modal por cima).
    private func failStartup(_ message: String) {
        appLoaded = false
        meeting = MeetingState()
        showStartupPage(title: "Não foi possível iniciar a Deixa", detail: message, retry: true)
    }

    private func waitForServer(attempt: Int) {
        guard let server, server.isRunning else { failStartup("O servidor local não iniciou. Verifique se a porta 5289 está livre."); return }
        guard attempt < 50 else {
            // Encerrado de propósito: sem o handler, a queda geraria um segundo aviso.
            server.terminationHandler = nil
            server.terminate()
            failStartup("O servidor local não respondeu.")
            return
        }
        var request = URLRequest(url: readiness)
        request.setValue(instanceID, forHTTPHeaderField: "X-Meetly-Instance")
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                if let response = response as? HTTPURLResponse, response.statusCode == 200,
                   self.server?.isRunning == true, let data,
                   let object = try? JSONSerialization.jsonObject(with: data) as? [String: String],
                   object["instance"] == self.instanceID {
                    self.loadApp()
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.waitForServer(attempt: attempt + 1) }
                }
            }
        }.resume()
    }

    private func loadApp() {
        var page = URLRequest(url: address)
        page.setValue(instanceID, forHTTPHeaderField: "X-Meetly-Instance")
        webView.load(page)
    }

    /// Página local (sem rede) enquanto o servidor sobe ou quando ele falha; as cores seguem o tema do sistema.
    private func showStartupPage(title: String, detail: String, retry: Bool) {
        let action = retry ? "<p><a href=\"\(retryScheme):go\">\(loc("Tentar de novo", "Try again"))</a></p>" : ""
        let langAttr = isPortuguese ? "pt-BR" : "en"
        let html = """
        <!doctype html><html lang="\(langAttr)"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
        :root { color-scheme: dark light; --bg: #090b10; --text: #edf1f7; --muted: #8e99ad; --accent: #5e8bff; --on-accent: #060913; }
        @media (prefers-color-scheme: light) { :root { --bg: #f4f5f8; --text: #111622; --muted: #465166; --accent: #2454dc; --on-accent: #ffffff; } }
        body { margin: 0; min-height: 100vh; display: grid; place-content: center; text-align: center; gap: 8px; padding: 24px;
               background: var(--bg); color: var(--text); font: 14px/1.55 -apple-system, BlinkMacSystemFont, system-ui, sans-serif; }
        h1 { margin: 0; font-size: 20px; line-height: 1.3; }
        p { margin: 0; color: var(--muted); }
        a { display: inline-block; margin-top: 12px; padding: 10px 16px; border-radius: 8px; background: var(--accent); color: var(--on-accent);
            font-weight: 600; text-decoration: none; }
        a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
        </style></head><body role="status"><h1>\(title)</h1><p>\(detail)</p>\(action)</body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func showError(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "A Deixa não iniciou"
        alert.informativeText = message
        alert.runModal()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Deixa"
        alert.informativeText = message
        alert.addButton(withTitle: "Confirmar")
        alert.addButton(withTitle: "Cancelar")
        alert.beginSheetModal(for: window) { response in completionHandler(response == .alertFirstButtonReturn) }
    }

    // MARK: - Fechar sem perder a reunião

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if sender === visualWindow { return true }
        guard mustConfirmQuit, !endConfirmed else { return true }
        if !confirmingEnd {
            confirmEnd { [weak self] confirmed in
                guard confirmed, let self else { return }
                self.endConfirmed = true
                self.window.close()
            }
        }
        return false
    }

    /// Desligar, reiniciar ou sair da conta: o macOS manda o motivo junto do pedido de encerrar.
    private var systemIsQuitting: Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent else { return false }
        let reason = AEKeyword(kAEQuitReason)
        return event.attributeDescriptor(forKeyword: reason) != nil || event.paramDescriptor(forKeyword: reason) != nil
    }

    /// Reunião sem baixar sempre confirma. Só o automático ligado avisa, mas não segura o desligamento do Mac.
    private var mustConfirmQuit: Bool {
        meeting.needsWarning && (meeting.needsConfirmation || !systemIsQuitting)
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard mustConfirmQuit, !endConfirmed, !terminating else { return .terminateNow }
        guard !confirmingEnd else { return .terminateCancel }
        confirmEnd { [weak self] confirmed in
            if confirmed { self?.endConfirmed = true }
            NSApp.reply(toApplicationShouldTerminate: confirmed)
        }
        return .terminateLater
    }

    private func confirmEnd(completion: @escaping (Bool) -> Void) {
        confirmingEnd = true
        let alert = NSAlert()
        alert.alertStyle = .warning
        let losesMeeting = meeting.needsConfirmation
        // Só o automático: o aviso aberto não segura o desligamento do Mac.
        alert.window.preventsApplicationTerminationWhenModal = losesMeeting
        if losesMeeting {
            alert.messageText = loc("Encerrar a reunião?", "End this meeting?")
            alert.informativeText = loc("A transcrição será apagada.", "The transcript will be erased.")
        } else {
            alert.messageText = loc("Encerrar a Deixa?", "Quit Deixa?")
            alert.informativeText = loc("O automático está ligado. Com a Deixa fechada, as próximas chamadas não serão transcritas. Para continuar, minimize a janela.",
                                        "Automatic is on. While Deixa is closed, your next calls won't be transcribed. To keep it running, minimize the window.")
        }
        let end = alert.addButton(withTitle: loc("Encerrar", "End"))
        let cancel = alert.addButton(withTitle: loc("Cancelar", "Cancel"))
        end.hasDestructiveAction = true
        end.keyEquivalent = ""
        cancel.keyEquivalent = "\r"
        let finish: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            guard let self else { return }
            self.confirmingEnd = false
            let confirmed = response == .alertFirstButtonReturn
            // Uma chamada começou com o aviso aberto: pergunta de novo, agora citando a transcrição.
            if confirmed, !losesMeeting, self.meeting.needsConfirmation {
                DispatchQueue.main.async { self.confirmEnd(completion: completion) }
                return
            }
            completion(confirmed)
        }
        NSApp.activate(ignoringOtherApps: true)
        if window.isMiniaturized { window.deminiaturize(nil) }
        if window.isVisible { alert.beginSheetModal(for: window, completionHandler: finish) }
        else { finish(alert.runModal()) }
    }

    func windowWillClose(_ notification: Notification) {
        if let closed = notification.object as? NSWindow, closed === visualWindow {
            visualWindow = nil
            visualWebView = nil
            return
        }
        NSApp.terminate(nil)
    }

    // MARK: - Ponte da página (somente ações da lista abaixo)

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == address.scheme, origin.host == address.host,
              origin.port == address.port, let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        switch type {
        case "copy":
            if let text = body["text"] as? String, text.utf8.count <= 8_000_000 {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
            }
        case "copyImage":
            copyPngDataUrl(body["dataUrl"] as? String)
        case "notifySummary":
            postSummaryNotification(
                id: body["id"] as? String ?? "",
                title: body["title"] as? String ?? "",
                body: body["body"] as? String ?? ""
            )
        case "openVisualWindow":
            openVisualWindow(title: body["title"] as? String ?? "Visual", svg: body["svg"] as? String ?? "",
                             theme: body["theme"] as? String ?? "dark")
        case "openSettings": openSettings(pane: body["pane"] as? String)
        case "openKnowledgeFolder": openKnowledgeFolder()
        case "setLocale":
            if let next = body["locale"] as? String {
                let normalized = next.lowercased().hasPrefix("pt") ? "pt-BR" : "en"
                UserDefaults.standard.set(normalized, forKey: uiLangKey)
                makeMenu()
            }
        case "state":
            let entries = (body["entries"] as? NSNumber)?.intValue ?? 0
            meeting = MeetingState(capturing: body["capturing"] as? Bool ?? false, entries: min(max(entries, 0), 1_000_000),
                                   automatic: body["automatic"] as? Bool ?? false)
        default: break
        }
    }

    private func copyPngDataUrl(_ dataUrl: String?) {
        let prefix = "data:image/png;base64,"
        guard let dataUrl, dataUrl.hasPrefix(prefix), dataUrl.utf8.count <= 16_000_000,
              let data = Data(base64Encoded: String(dataUrl.dropFirst(prefix.count))),
              NSImage(data: data) != nil else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setData(data, forType: .png)
    }

    // MARK: - Notificação de resumo pronto sem roubar foco (AGE-5667 / T6)

    /// Envia aviso discreto no macOS só quando a janela não está em foco; nunca chama NSApp.activate aqui.
    private func postSummaryNotification(id: String, title: String, body: String) {
        guard Bundle.main.bundleIdentifier != nil else { return }
        guard !(NSApp.isActive && window.isVisible && !window.isMiniaturized) else { return }
        let safeId = id.trimmingCharacters(in: .whitespacesAndNewlines)
        guard safeId.count >= 8, safeId.count <= 64,
              safeId.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) || $0 == "-" }) else { return }
        let cleanTitle = String(title.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
        let cleanBody = String(body.trimmingCharacters(in: .whitespacesAndNewlines).prefix(160))
        guard !cleanTitle.isEmpty, !cleanBody.isEmpty else { return }
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert]) { granted, _ in
            guard granted else { return }
            let content = UNMutableNotificationContent()
            content.title = cleanTitle
            content.body = cleanBody
            content.userInfo = ["meetingId": safeId]
            let request = UNNotificationRequest(identifier: "deixa-summary-\(safeId)", content: content, trigger: nil)
            center.add(request, withCompletionHandler: nil)
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        defer { completionHandler() }
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        guard let meetingId = response.notification.request.content.userInfo["meetingId"] as? String else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            if self.window.isMiniaturized { self.window.deminiaturize(nil) }
            self.window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            guard let data = try? JSONSerialization.data(withJSONObject: [meetingId]),
                  let list = String(data: data, encoding: .utf8) else { return }
            self.webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('deixa:open-review', {detail: {id: \(list)[0]}}))")
        }
    }

    /// Janela limpa só com o diagrama SVG (sem transcrição, Radar ou scripts) para compartilhar na call.
    private func openVisualWindow(title: String, svg: String, theme: String) {
        guard svg.utf8.count > 0, svg.utf8.count <= 2_000_000,
              svg.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("<svg") else { return }
        let safeTitle = String(title.prefix(120)).replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
        let bg = theme == "light" ? "#f4f5f8" : "#090b10"
        let fg = theme == "light" ? "#111622" : "#edf1f7"
        let html = """
        <!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
        <style>
        html,body{margin:0;height:100%;background:\(bg);color:\(fg);font:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;}
        body{display:flex;flex-direction:column;padding:24px;box-sizing:border-box;gap:14px;}
        h1{margin:0;font-size:18px;font-weight:600;letter-spacing:-0.01em;}
        .stage{flex:1;display:flex;align-items:center;justify-content:center;overflow:auto;}
        svg{max-width:100%;max-height:100%;height:auto;width:auto;}
        </style></head><body><h1>\(safeTitle)</h1><div class="stage">\(svg)</div></body></html>
        """
        if visualWindow == nil {
            let cfg = WKWebViewConfiguration()
            cfg.defaultWebpagePreferences.allowsContentJavaScript = false
            let view = WKWebView(frame: .zero, configuration: cfg)
            let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1080, height: 720),
                               styleMask: [.titled, .closable, .miniaturizable, .resizable],
                               backing: .buffered, defer: false)
            win.minSize = NSSize(width: 480, height: 320)
            win.titlebarAppearsTransparent = true
            win.backgroundColor = themeBackground
            win.contentView = view
            win.delegate = self
            win.center()
            visualWindow = win
            visualWebView = view
        }
        let winBg = theme == "light"
            ? NSColor(srgbRed: 0xf4 / 255, green: 0xf5 / 255, blue: 0xf8 / 255, alpha: 1)
            : NSColor(srgbRed: 0x09 / 255, green: 0x0b / 255, blue: 0x10 / 255, alpha: 1)
        visualWindow?.backgroundColor = winBg
        visualWindow?.appearance = NSAppearance(named: theme == "light" ? .aqua : .darkAqua)
        visualWindow?.title = "Deixa — \(String(title.prefix(80)))"
        visualWebView?.loadHTMLString(html, baseURL: nil)
        visualWindow?.makeKeyAndOrderFront(nil)
    }

    private func openSettings(pane: String?) {
        let anchors = ["screen": "Privacy_ScreenCapture", "microphone": "Privacy_Microphone"]
        guard let pane, let anchor = anchors[pane],
              let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(anchor)") else { return }
        NSWorkspace.shared.open(url)
    }

    private func openKnowledgeFolder() {
        guard let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return }
        // O caminho mantém "Meetly" por compatibilidade com bases já existentes.
        let folder = support.appendingPathComponent("Meetly/knowledge", isDirectory: true)
        do { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
        catch { showNotice("Não foi possível criar a pasta da base: \(error.localizedDescription)"); return }
        NSWorkspace.shared.open(folder)
    }

    // MARK: - Downloads (ata e respostas) com "Salvar como"

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.request.url?.scheme == retryScheme {
            decisionHandler(.cancel)
            retryStartup()
            return
        }
        decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow)
    }

    // MARK: - Carga da página local (início e falha com nova tentativa)

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url?.host == address.host, webView.url?.port == address.port { appLoaded = true }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loadFailed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loadFailed(error) }

    private func loadFailed(_ error: Error) {
        let code = (error as NSError).code
        // Cancelamento e troca de navegação por download não são falha.
        if appLoaded || code == NSURLErrorCancelled || (error as NSError).domain == "WebKitErrorDomain" { return }
        showStartupPage(title: "Não foi possível abrir a Deixa", detail: "A página local não carregou. Tente de novo; se persistir, encerre e abra a Deixa.", retry: true)
    }

    private func retryStartup() {
        appLoaded = false
        showStartupPage(title: "Iniciando a Deixa…", detail: "Preparando a transcrição local. Isso leva alguns segundos.", retry: false)
        // Servidor que morreu precisa ser iniciado de novo; um vivo só espera a resposta.
        if let server, server.isRunning { waitForServer(attempt: 0) } else { startServer() }
    }

    /// O processo de conteúdo da página caiu (memória, falha): recarrega e descarta o estado antigo da reunião.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        meeting = MeetingState()
        appLoaded = false
        loadApp()
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")
        let attachment = disposition?.lowercased().hasPrefix("attachment") == true
        decisionHandler(attachment ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { track(download) }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { track(download) }

    private func track(_ download: WKDownload) {
        download.delegate = self
        downloadsInFlight[ObjectIdentifier(download)] = download
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { [weak self] result in
            guard result == .OK, let url = panel.url else { completionHandler(nil); return }
            // O painel já confirmou a substituição, mas o arquivo atual só é trocado quando o download termina.
            let temp = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString, isDirectory: true)
                .appendingPathComponent(url.lastPathComponent)
            do { try FileManager.default.createDirectory(at: temp.deletingLastPathComponent(), withIntermediateDirectories: true) }
            catch { self?.showNotice("Não foi possível salvar o arquivo: \(error.localizedDescription)"); completionHandler(nil); return }
            self?.downloadTargets[ObjectIdentifier(download)] = url
            self?.downloadTemps[ObjectIdentifier(download)] = temp
            completionHandler(temp)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        let key = ObjectIdentifier(download)
        downloadsInFlight[key] = nil
        let temp = downloadTemps.removeValue(forKey: key)
        guard let url = downloadTargets.removeValue(forKey: key), let temp else { discardTemp(temp); return }
        defer { discardTemp(temp) }
        do {
            if FileManager.default.fileExists(atPath: url.path) {
                _ = try FileManager.default.replaceItemAt(url, withItemAt: temp)
            } else {
                try FileManager.default.moveItem(at: temp, to: url)
            }
        } catch {
            showNotice("Não foi possível salvar o arquivo: \(error.localizedDescription)")
            return
        }
        // O caminho diz à página qual pedido terminou (o nome do arquivo é escolhido pelo usuário).
        let source = download.originalRequest?.url?.path ?? ""
        guard let data = try? JSONSerialization.data(withJSONObject: [url.lastPathComponent, source]),
              let list = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('deixa:saved', {detail: {name: \(list)[0], path: \(list)[1]}}))")
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let key = ObjectIdentifier(download)
        downloadsInFlight[key] = nil
        let target = downloadTargets.removeValue(forKey: key)
        discardTemp(downloadTemps.removeValue(forKey: key))
        // Cancelar o "Salvar como" não é falha.
        if target != nil, (error as NSError).code != NSURLErrorCancelled {
            showNotice("Não foi possível salvar o arquivo: \(error.localizedDescription)")
        }
    }

    /// Apaga o arquivo provisório do download e a pasta única criada para ele.
    private func discardTemp(_ temp: URL?) {
        guard let temp else { return }
        try? FileManager.default.removeItem(at: temp.deletingLastPathComponent())
    }

    private func showNotice(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "Deixa"
        alert.informativeText = message
        alert.runModal()
    }

    func applicationWillTerminate(_ notification: Notification) {
        terminating = true
        if let server, server.isRunning {
            server.terminate()
            let deadline = Date().addingTimeInterval(3)
            while server.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.02) }
            if server.isRunning { kill(server.processIdentifier, SIGKILL) }
        }
    }
}
