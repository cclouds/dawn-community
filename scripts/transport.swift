import Foundation

// URLSession applies macOS proxy rules including PAC. Never forward credentials on a redirect.
final class Transfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        FileHandle.standardOutput.write(Data("\(code)\n".utf8))
        completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        FileHandle.standardOutput.write(data)
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error = error {
            FileHandle.standardError.write(Data(error.localizedDescription.utf8))
            exit(1)
        }
        exit(0)
    }
}
struct Input: Decodable {
    let url: URL
    let headers: [String:String]
    let body: String?
    let proxy: String
}
let input = try JSONDecoder().decode(Input.self, from: FileHandle.standardInput.readDataToEndOfFile())
let config = URLSessionConfiguration.ephemeral
config.timeoutIntervalForRequest = 120
config.timeoutIntervalForResource = 1800
config.httpShouldSetCookies = false
if input.proxy != "system" {
    var settings: [String:Any] = ["HTTPEnable":0,"HTTPSEnable":0,"SOCKSEnable":0,"ProxyAutoConfigEnable":0,"ProxyAutoDiscoveryEnable":0]
    if input.proxy != "direct" {
        guard let p = URL(string: input.proxy), let host = p.host, let port = p.port else { exit(2) }
        for kind in p.scheme == "socks5" ? ["SOCKS"] : ["HTTP","HTTPS"] {
            settings[kind+"Enable"] = 1
            settings[kind+"Proxy"] = host
            settings[kind+"Port"] = port
        }
    }
    config.connectionProxyDictionary = settings
}
var request = URLRequest(url:input.url)
request.allHTTPHeaderFields = input.headers
if let body = input.body {
    request.httpMethod = "POST"
    request.httpBody = Data(body.utf8)
}
let session = URLSession(configuration:config,delegate:Transfer(),delegateQueue:nil)
session.dataTask(with:request).resume()
dispatchMain()
