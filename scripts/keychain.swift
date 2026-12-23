import Foundation
import Security

guard CommandLine.arguments.count == 3, UUID(uuidString: CommandLine.arguments[2]) != nil else {
  exit(2)
}
var query: [String: Any] = [
  kSecClass as String: kSecClassGenericPassword,
  kSecAttrService as String: "local.dawncommunity.desktop.credentials",
  kSecAttrAccount as String: CommandLine.arguments[2],
  kSecAttrSynchronizable as String: false,
]
let status: OSStatus
switch CommandLine.arguments[1] {
case "write":
  query[kSecValueData as String] = FileHandle.standardInput.readDataToEndOfFile()
  status = SecItemAdd(query as CFDictionary, nil)
case "read":
  query[kSecReturnData as String] = true
  var item: CFTypeRef?
  status = SecItemCopyMatching(query as CFDictionary, &item)
  if let data = item as? Data { FileHandle.standardOutput.write(data) }
case "delete":
  status = SecItemDelete(query as CFDictionary)
  if status == errSecItemNotFound { exit(0) }
default: exit(2)
}
if status != errSecSuccess {
  FileHandle.standardError.write(Data(String(status).utf8))
  exit(1)
}
