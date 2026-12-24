import AppKit
import Carbon
import ServiceManagement
import UserNotifications
import WebKit

final class Shell: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  UNUserNotificationCenterDelegate, WKScriptMessageHandler
{
  private var english = false
  private let menuLabels = [
    "打开 Dawn Community": "Open Dawn Community", "快速输入　⌃⌥D": "Quick input   ⌃⌥D",
    "待我处理": "To-do", "桌面通知": "Desktop notifications", "登录时启动": "Launch at Login", "退出 Dawn Community": "Quit Dawn Community",
    "快速输入（快捷键不可用）": "Quick input (shortcut unavailable)", "退出": "Quit", "编辑": "Edit", "撤销": "Undo",
    "剪切": "Cut", "拷贝": "Copy", "粘贴": "Paste", "全选": "Select All",
  ]
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, origin.host == "127.0.0.1", origin.port == port else {
      return
    }
    if message.name == "language", let value = message.body as? String {
      english = value == "en"
      func update(_ menu: NSMenu?) {
        guard let menu else { return }
        for item in menu.items {
          if let label = menuLabels[item.title], english {
            item.title = label
          } else if !english, let pair = menuLabels.first(where: { $0.value == item.title }) {
            item.title = pair.key
          }
          if let sub = item.submenu {
            sub.title = item.title
            update(sub)
          }
        }
      }
      update(status.menu)
      update(NSApp.mainMenu)
      return
    }
    let fileName: String
    let content: String
    if let dict = message.body as? [String: String], let name = dict["name"],
      let body = dict["content"]
    {
      fileName = name
      content = body
    } else if let value = message.body as? String {
      fileName = "Dawn-Community.json"
      content = value
    } else {
      return
    }
    let panel = NSSavePanel()
    panel.nameFieldStringValue = fileName
    panel.beginSheetModal(for: window) { result in
      guard result == .OK, let url = panel.url else { return }
      do {
        try Data(content.utf8).write(to: url, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
      } catch { NSAlert(error: error).runModal() }
    }
  }
  private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
  private var hotkey: EventHotKeyRef?
  private var hotkeyHandler: EventHandlerRef?
  private var alerts: NSMenuItem!
  private var loginItem: NSMenuItem!
  private var queued = ""
  private var ready = false

  func setupMenu() {
    status.button?.image = NSImage(
      systemSymbolName: "sunrise.fill", accessibilityDescription: "Dawn Community")
    status.button?.toolTip = "Dawn Community"
    let menu = NSMenu()
    func add(_ title: String, _ action: Selector) -> NSMenuItem {
      let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
      item.target = self
      return item
    }
    _ = add("打开 Dawn Community", #selector(showWindow))
    let quickItem = add("快速输入　⌃⌥D", #selector(quick))
    _ = add("待我处理", #selector(todos))
    menu.addItem(.separator())
    alerts = add("桌面通知", #selector(toggleAlerts))
    alerts.state = UserDefaults.standard.bool(forKey: "alerts") ? .on : .off
    loginItem = add("登录时启动", #selector(toggleLoginItem))
    if #available(macOS 13.0, *) {
      loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    } else {
      loginItem.isHidden = true
    }
    UNUserNotificationCenter.current().delegate = self
    menu.addItem(.separator())
    _ = add("退出 Dawn Community", #selector(quit))
    status.menu = menu
    var event = EventTypeSpec(
      eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    let result = InstallEventHandler(
      GetApplicationEventTarget(),
      { _, event, context in
        guard let context, let event else { return OSStatus(eventNotHandledErr) }
        var key = EventHotKeyID()
        guard
          GetEventParameter(
            event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
            MemoryLayout<EventHotKeyID>.size, nil, &key) == noErr,
          key.signature == 0x4441_5743, key.id == 1
        else { return OSStatus(eventNotHandledErr) }
        let shell = Unmanaged<Shell>.fromOpaque(context).takeUnretainedValue()
        DispatchQueue.main.async { shell.quick() }
        return noErr
      }, 1, &event, Unmanaged.passUnretained(self).toOpaque(), &hotkeyHandler)
    if result != noErr
      || RegisterEventHotKey(
        UInt32(kVK_ANSI_D), UInt32(controlKey | optionKey),
        EventHotKeyID(signature: 0x4441_5743, id: 1), GetApplicationEventTarget(), 0, &hotkey)
        != noErr
    {
      quickItem.title = "快速输入（快捷键不可用）"
    }
  }
  @objc func quit() { NSApp.terminate(nil) }
  @objc func showWindow() {
    if window.isMiniaturized { window.deminiaturize(nil) }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }
  func route(_ action: String) {
    showWindow()
    guard ready, let view = window.contentView as? WKWebView else {
      queued = action
      return
    }
    view.evaluateJavaScript("window.desktopAction('" + action + "')")
  }
  @objc func quick() { route("quick") }
  @objc func todos() { route("todos") }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    ready = true
    if !queued.isEmpty {
      route(queued)
      queued = ""
    }
  }
  @objc func toggleLoginItem() {
    guard #available(macOS 13.0, *) else { return }
    do {
      if SMAppService.mainApp.status == .enabled {
        try SMAppService.mainApp.unregister()
      } else {
        try SMAppService.mainApp.register()
      }
      loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
      if SMAppService.mainApp.status == .requiresApproval {
        showWindow()
        let alert = NSAlert()
        alert.messageText =
          english
          ? "Allow Dawn Community in System Settings → General → Login Items."
          : "请在「系统设置 → 通用 → 登录项」中允许 Dawn Community 开机启动。"
        alert.runModal()
      }
    } catch {
      loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
      showWindow()
      let alert = NSAlert()
      alert.messageText =
        english
        ? "Could not update Launch at Login. Move Dawn Community.app to Applications and try again."
        : "无法更新登录时启动设置，请将 Dawn Community.app 移至「应用程序」目录后重试。"
      alert.informativeText = error.localizedDescription
      alert.runModal()
    }
  }
  @objc func handleWake() {
    guard backend.isRunning else { return }
    try? input.fileHandleForWriting.write(contentsOf: Data("wake\n".utf8))
  }
  @objc func toggleAlerts() {
    if alerts.state == .on {
      alerts.state = .off
      UserDefaults.standard.set(false, forKey: "alerts")
      return
    }
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) {
      allowed, _ in
      DispatchQueue.main.async {
        self.alerts.state = allowed ? .on : .off
        UserDefaults.standard.set(allowed, forKey: "alerts")
        if !allowed {
          self.showWindow()
          let alert = NSAlert()
          alert.messageText =
            self.english
            ? "Allow Dawn Community notifications in System Settings."
            : "请在系统设置的通知中允许 Dawn Community 发送通知。"
          alert.runModal()
        }
      }
    }
  }
  func receive(_ data: Data) {
    guard UserDefaults.standard.bool(forKey: "alerts") else { return }
    for byte in data {
      guard
        let text: [String] = [
          84: ["定时提醒", "提醒已送达主会话"], 74: ["智能体任务", "任务状态已更新，请查看主会话"], 70: ["执行异常", "请在主会话中查看原因"],
        ][Int(byte)]
      else { continue }
      let content = UNMutableNotificationContent()
      let translated =
        [
          84: ["Reminder", "Delivered to Main chat"],
          74: ["Agent task", "Check Main chat for the result"],
          70: ["Run failed", "See Main chat for details"],
        ][Int(byte)] ?? text
      content.title = english ? translated[0] : text[0]
      content.body = english ? translated[1] : text[1]
      content.sound = .default
      UNUserNotificationCenter.current().add(
        UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil),
        withCompletionHandler: nil)
    }
  }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .sound])
  }
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    DispatchQueue.main.async {
      self.route("main")
      completionHandler()
    }
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    showWindow()
    return true
  }

  private func parseVersion(_ raw: String) -> (Int, Int, Int)? {
    let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
      .trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
    let parts = clean.split(separator: ".").compactMap { Int($0) }
    guard parts.count >= 2 else { return nil }
    return (parts[0], parts[1], parts.count >= 3 ? parts[2] : 0)
  }
  private func isSupportedNode(_ path: String) -> Bool {
    guard !path.isEmpty, FileManager.default.isExecutableFile(atPath: path) else { return false }
    let proc = Process()
    let out = Pipe()
    proc.executableURL = URL(fileURLWithPath: path)
    proc.arguments = ["-v"]
    proc.standardOutput = out
    proc.standardError = FileHandle.nullDevice
    do {
      try proc.run()
      proc.waitUntilExit()
    } catch {
      return false
    }
    guard proc.terminationStatus == 0,
      let text = String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8),
      let (major, minor, _) = parseVersion(text)
    else { return false }
    return major > 22 || (major == 22 && minor >= 19)
  }
  private func resolveNode(root: URL, home: String) -> String? {
    var candidates: [String] = []
    candidates.append(root.appendingPathComponent("node").path)
    if let envNode = ProcessInfo.processInfo.environment["DAWN_NODE"], !envNode.isEmpty {
      candidates.append(envNode)
    }
    if let saved = try? String(contentsOf: root.appendingPathComponent("runtime"), encoding: .utf8)
    {
      let trimmed = saved.trimmingCharacters(in: .whitespacesAndNewlines)
      if !trimmed.isEmpty { candidates.append(trimmed) }
    }
    candidates.append(contentsOf: [
      "/opt/homebrew/bin/node",
      "/usr/local/bin/node",
      home + "/.volta/bin/node",
      home + "/.asdf/shims/node",
      home + "/.mise/shims/node",
      home + "/.local/share/mise/shims/node",
    ])
    let fm = FileManager.default
    let nvmDir = home + "/.nvm/versions/node"
    if let dirs = try? fm.contentsOfDirectory(atPath: nvmDir) {
      let sorted = dirs.sorted { a, b in
        let va = parseVersion(a) ?? (0, 0, 0)
        let vb = parseVersion(b) ?? (0, 0, 0)
        return va > vb
      }
      for dir in sorted { candidates.append(nvmDir + "/" + dir + "/bin/node") }
    }
    let fnmDir = home + "/.fnm/node-versions"
    if let dirs = try? fm.contentsOfDirectory(atPath: fnmDir) {
      let sorted = dirs.sorted { a, b in
        let va = parseVersion(a) ?? (0, 0, 0)
        let vb = parseVersion(b) ?? (0, 0, 0)
        return va > vb
      }
      for dir in sorted { candidates.append(fnmDir + "/" + dir + "/installation/bin/node") }
    }
    if let pathEnv = ProcessInfo.processInfo.environment["PATH"] {
      for dir in pathEnv.split(separator: ":") {
        candidates.append(String(dir) + "/node")
      }
    }
    var seen = Set<String>()
    for candidate in candidates {
      guard seen.insert(candidate).inserted else { continue }
      if isSupportedNode(candidate) { return candidate }
    }
    return nil
  }

  var window: NSWindow!
  let backend = Process()
  let input = Pipe()
  var port: Int?
  func applicationDidFinishLaunching(_ notification: Notification) {
    let root = Bundle.main.resourceURL!
    let home = NSHomeDirectory()
    let app = NSApplication.shared
    let preferEn = Locale.preferredLanguages.first?.hasPrefix("en") == true
    guard let node = resolveNode(root: root, home: home) else {
      let alert = NSAlert()
      alert.messageText =
        preferEn
        ? "Node.js 22.19 or later is required."
        : "需要 Node.js 22.19 或更高版本。"
      alert.informativeText =
        preferEn
        ? "Install Node.js (e.g. brew install node) or download the bundled Dawn Community release."
        : "请先安装 Node.js（例如执行 brew install node），或下载内置运行时的 Dawn Community 发行版。"
      alert.runModal()
      app.terminate(nil)
      return
    }
    // 同一路径覆盖安装后，Dock 可能仍使用上次启动的图标。
    if let file = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
      let icon = NSImage(contentsOf: root.appendingPathComponent(file))
    {
      app.applicationIconImage = icon
      app.dockTile.display()
    }
    let menu = NSMenu()
    app.mainMenu = menu
    for (name, actions) in [
      ("Dawn Community", [("退出", #selector(NSApplication.terminate(_:)), "q")]),
      (
        "编辑",
        [
          ("撤销", Selector(("undo:")), "z"), ("剪切", #selector(NSText.cut(_:)), "x"),
          ("拷贝", #selector(NSText.copy(_:)), "c"), ("粘贴", #selector(NSText.paste(_:)), "v"),
          ("全选", #selector(NSText.selectAll(_:)), "a"),
        ]
      ),
    ] {
      let sub = NSMenu(title: name)
      menu.addItem(withTitle: name, action: nil, keyEquivalent: "").submenu = sub
      for (title, action, key) in actions {
        sub.addItem(withTitle: title, action: action, keyEquivalent: key)
      }
    }
    backend.executableURL = URL(fileURLWithPath: node)
    backend.arguments = [root.appendingPathComponent("server.js").path, "--desktop"]
    var env = ProcessInfo.processInfo.environment
    env["PATH"] =
      URL(fileURLWithPath: node).deletingLastPathComponent().path + ":" + home
      + "/.local/bin:/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
    backend.environment = env
    let output = Pipe()
    backend.standardOutput = output
    backend.standardInput = input
    do { try backend.run() } catch {
      NSAlert(error: error).runModal()
      app.terminate(nil)
      return
    }
    var data = Data()
    let reader = output.fileHandleForReading
    while data.count < 256, let byte = reader.readData(ofLength: 1).first, byte != 10 {
      data.append(byte)
    }
    guard let line = String(data: data, encoding: .utf8),
      let url = URL(string: line.trimmingCharacters(in: .whitespacesAndNewlines)), let p = url.port
    else {
      let alert = NSAlert()
      alert.messageText = "本地服务启动失败，请检查 Node 版本和数据目录。"
      alert.runModal()
      app.terminate(nil)
      return
    }
    port = p
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1160, height: 780),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
    )
    window.minSize = NSSize(width: 850, height: 580)
    window.title = "Dawn Community"
    window.center()
    window.isReleasedWhenClosed = false
    let config = WKWebViewConfiguration()
    config.userContentController.add(self, name: "backup")
    config.userContentController.add(self, name: "language")
    config.websiteDataStore = .nonPersistent()
    let view = WKWebView(frame: window.contentView!.bounds, configuration: config)
    view.navigationDelegate = self
    view.uiDelegate = self
    window.contentView = view
    setupMenu()
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(handleWake), name: NSWorkspace.didWakeNotification, object: nil)
    reader.readabilityHandler = { [weak self] file in
      let bytes = file.availableData
      if bytes.isEmpty {
        file.readabilityHandler = nil
        return
      }
      DispatchQueue.main.async { self?.receive(bytes) }
    }
    view.load(URLRequest(url: url))
    window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
  }
  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.beginSheetModal(for: window) { response in
      completionHandler(response == .OK ? panel.urls : nil)
    }
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor a: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let u = a.request.url else {
      decisionHandler(.cancel)
      return
    }
    if u.host == "127.0.0.1" && u.port == port {
      decisionHandler(.allow)
      return
    }
    if u.scheme == "https" && a.navigationType == .linkActivated { NSWorkspace.shared.open(u) }
    decisionHandler(.cancel)
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
  func applicationWillTerminate(_ notification: Notification) {
    if let hotkey { UnregisterEventHotKey(hotkey) }
    if let hotkeyHandler { RemoveEventHandler(hotkeyHandler) }
    input.fileHandleForWriting.closeFile()
  }
}
let app = NSApplication.shared
let shell = Shell()
app.delegate = shell
app.setActivationPolicy(.regular)
app.run()
