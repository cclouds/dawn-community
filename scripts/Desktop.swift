import AppKit
import WebKit

final class Shell: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    let backend = Process()
    let input = Pipe()
    var port: Int?
    func applicationDidFinishLaunching(_ notification: Notification) {
        let root=Bundle.main.resourceURL!
        let node=try! String(contentsOf:root.appendingPathComponent("runtime"),encoding:.utf8)
        let app = NSApplication.shared
        // 同一路径覆盖安装后，Dock 可能仍使用上次启动的图标。
        if let file = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
           let icon = NSImage(contentsOf: root.appendingPathComponent(file)) {
            app.applicationIconImage = icon
            app.dockTile.display()
        }
        let menu=NSMenu()
        app.mainMenu=menu
        for (name,actions) in [("Dawn Community",[("退出",#selector(NSApplication.terminate(_:)),"q")]),("编辑",[("撤销",Selector(("undo:")),"z"),("剪切",#selector(NSText.cut(_:)),"x"),("拷贝",#selector(NSText.copy(_:)),"c"),("粘贴",#selector(NSText.paste(_:)),"v"),("全选",#selector(NSText.selectAll(_:)),"a")])] {
            let sub=NSMenu(title:name)
            menu.addItem(withTitle:name,action:nil,keyEquivalent:"").submenu=sub
            for (title,action,key) in actions {sub.addItem(withTitle:title,action:action,keyEquivalent:key)}
        }
        let home=NSHomeDirectory()
        backend.executableURL=URL(fileURLWithPath:node)
        backend.arguments=[root.appendingPathComponent("server.js").path,"--desktop"]
        var env=ProcessInfo.processInfo.environment
        env["PATH"]=URL(fileURLWithPath:node).deletingLastPathComponent().path+":"+home+"/.local/bin:/opt/homebrew/bin:/usr/local/bin:"+(env["PATH"] ?? "/usr/bin:/bin")
        backend.environment=env
        let output=Pipe()
        backend.standardOutput=output
        backend.standardInput=input
        do {try backend.run()} catch {NSAlert(error:error).runModal();app.terminate(nil);return}
        let data=output.fileHandleForReading.availableData
        guard let line=String(data:data,encoding:.utf8), let url=URL(string:line.trimmingCharacters(in:.whitespacesAndNewlines)),let p=url.port else {
            let alert=NSAlert();alert.messageText="本地服务启动失败，请检查 Node 版本和数据目录。";alert.runModal();app.terminate(nil);return
        }
        port=p
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1160,height:780),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.minSize=NSSize(width:850,height:580)
        window.title="Dawn Community"
        window.center()
        window.isReleasedWhenClosed=false
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let view=WKWebView(frame:window.contentView!.bounds,configuration:config)
        view.navigationDelegate=self
        view.uiDelegate=self
        window.contentView=view
        view.load(URLRequest(url:url))
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps:true)
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        panel.beginSheetModal(for:window){ response in completionHandler(response == .OK ? panel.urls:nil) }
    }
    func webView(_ webView:WKWebView,decidePolicyFor a:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        guard let u=a.request.url else {decisionHandler(.cancel);return}
        if u.host=="127.0.0.1" && u.port==port {decisionHandler(.allow);return}
        if u.scheme=="https" && a.navigationType == .linkActivated {NSWorkspace.shared.open(u)}
        decisionHandler(.cancel)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func applicationWillTerminate(_ notification: Notification){input.fileHandleForWriting.closeFile()}
}
let app=NSApplication.shared
let shell=Shell()
app.delegate=shell
app.setActivationPolicy(.regular)
app.run()
