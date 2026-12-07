// Sent to the system Swift interpreter on stdin, not through a browser or RPC.
export const macSetupSource = String.raw`
import AppKit
import Security
import Darwin

let args = CommandLine.arguments
guard args.count == 5 else { exit(1) }
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let mainMenu = NSMenu()
let editItem = NSMenuItem()
let editMenu = NSMenu(title: "Edit")
editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
editItem.submenu = editMenu
mainMenu.addItem(editItem)
app.mainMenu = mainMenu
app.activate(ignoringOtherApps: true)

let input = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 350, height: 25))
input.placeholderString = "Machine-account access token"

nonisolated(unsafe) var tokenField: NSSecureTextField!

final class TokenPasteTarget: NSObject {
    @objc func pasteToken(_ sender: NSButton) {
        // Read the clipboard only on an explicit click, inside the native helper.
        guard let field = tokenField,
              let text = NSPasteboard.general.string(forType: .string),
              !text.isEmpty else {
            NSSound.beep()
            return
        }
        field.window?.endEditing(for: field)
        field.stringValue = text
        field.window?.makeFirstResponder(field)
    }
}

tokenField = input
let pasteTarget = TokenPasteTarget()
let pasteButton = NSButton(title: "Paste Token", target: pasteTarget, action: #selector(TokenPasteTarget.pasteToken(_:)))
pasteButton.bezelStyle = .rounded
let accessory = NSStackView(views: [input, pasteButton])
accessory.orientation = .horizontal
accessory.alignment = .centerY
accessory.spacing = 8
input.widthAnchor.constraint(equalToConstant: 265).isActive = true
accessory.frame.size = accessory.fittingSize
let alert = NSAlert()
alert.messageText = "Connect Bitwarden to Paseo Secret Pass"
alert.informativeText = "Paste a Bitwarden Secrets Manager machine-account token with read-only project access. This Mac saves it in your login keychain after verification."
alert.accessoryView = accessory
alert.addButton(withTitle: "Connect")
alert.addButton(withTitle: "Cancel")
alert.window.initialFirstResponder = input
alert.window.level = .floating
func showError(_ message: String) {
    let error = NSAlert()
    error.messageText = "Bitwarden setup did not finish"
    error.informativeText = message
    error.runModal()
}

while alert.runModal() == .alertFirstButtonReturn {
    input.validateEditing()
    alert.window.endEditing(for: input)
    let token = input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    input.stringValue = ""
    guard !token.isEmpty, token.utf8.count <= 4096, token.utf8.allSatisfy({ 33...126 ~= $0 }) else {
        showError("No usable token was entered. Copy the complete access token in Bitwarden and click Paste Token.")
        continue
    }
    guard token.contains(":") else {
        showError("This is not a complete machine-account access token. Copy the token created under Machine Accounts, not a project ID or secret record ID.")
        continue
    }
    let bws = Process()
    bws.executableURL = URL(fileURLWithPath: args[1])
    bws.currentDirectoryURL = URL(fileURLWithPath: args[4], isDirectory: true)
    bws.arguments = ["project", "list", "--output", "json", "--color", "no", "--config-file", args[2]]
    bws.environment = ["HOME": args[4], "PATH": "/usr/bin:/bin", "BWS_ACCESS_TOKEN": token]
    bws.standardInput = FileHandle.nullDevice
    bws.standardOutput = FileHandle.nullDevice
    let diagnostics = Pipe()
    bws.standardError = diagnostics
    do { try bws.run() } catch {
        showError("Could not start the Bitwarden CLI on this Mac.")
        exit(1)
    }
    let pid = bws.processIdentifier
    let timeout = DispatchWorkItem { if bws.isRunning { kill(pid, SIGKILL) } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 20, execute: timeout)
    try? diagnostics.fileHandleForWriting.close()
    // Keep diagnostics local. Drain the pipe without retaining unbounded output.
    var detail = Data()
    while let chunk = try? diagnostics.fileHandleForReading.read(upToCount: 4096), !chunk.isEmpty {
        detail.append(chunk.prefix(max(0, 8192 - detail.count)))
    }
    try? diagnostics.fileHandleForReading.close()
    bws.waitUntilExit()
    timeout.cancel()
    bws.environment = nil
    guard bws.terminationReason == .exit, bws.terminationStatus == 0 else {
        let reason = String(decoding: detail, as: UTF8.self).lowercased()
        if bws.terminationReason == .uncaughtSignal {
            showError("Bitwarden verification was interrupted or timed out. Check the Mac’s network connection and try again.")
        } else if reason.contains("invalid_client") {
            showError("Bitwarden rejected this token. Create a fresh access token under Machine Accounts in the same Bitwarden organization and region as the project.")
        } else if reason.contains("decryption key") || reason.contains("invalid access token") {
            showError("Bitwarden could not read this token. Copy the complete access token from the machine account, not the record ID.")
        } else if reason.contains("403") || reason.contains("forbidden") {
            showError("Bitwarden denied access. Check that this machine account has read access to the project.")
        } else {
            showError("The Bitwarden CLI could not verify this connection. Check the token and this Mac’s connection to Bitwarden.")
        }
        continue
    }
    var keychain: SecKeychain?
    guard SecKeychainOpen(args[3], &keychain) == errSecSuccess, let keychain else {
        showError("The login keychain could not be opened.")
        exit(1)
    }
    let service = "paseo-bitwarden-machine-token"
    let account = "paseo-bitwarden"
    // Never silently replace an existing item; this is first-time setup.
    let status = token.utf8CString.withUnsafeBufferPointer {
        SecKeychainAddGenericPassword(keychain, UInt32(service.utf8.count), service,
            UInt32(account.utf8.count), account, UInt32($0.count - 1), $0.baseAddress!, nil)
    }
    if status == errSecDuplicateItem {
        showError("A Paseo machine token is already saved. To replace it, remove the existing Paseo item from the login keychain and try again.")
        exit(1)
    }
    guard status == errSecSuccess else {
        showError("macOS could not save the token in your login keychain.")
        exit(1)
    }
    exit(0)
}
exit(2)
`;
