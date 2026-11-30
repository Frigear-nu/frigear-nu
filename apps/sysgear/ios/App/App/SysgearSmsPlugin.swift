import Capacitor
import Foundation
import MessageUI

/// `SysgearSms` on iOS (TypeScript side: `app/utils/sysgear-native.ts`). iOS has no public API to send or read texts
/// without the user, so this only does assisted send: the compose sheet, filled in, for the holder to tap Send.
/// Receiving is a Shortcuts automation (the app's setup screen). The gateway methods do nothing here.
@objc(SysgearSmsPlugin)
public class SysgearSmsPlugin: CAPPlugin, CAPBridgedPlugin, MFMessageComposeViewControllerDelegate {
    public let identifier = "SysgearSmsPlugin"
    public let jsName = "SysgearSms"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listLines", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startGateway", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopGateway", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "wake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compose", returnType: CAPPluginReturnPromise),
    ]

    private var pendingCompose: CAPPluginCall?

    private func permissionResult() -> [String: Any] {
        // Nothing to ask for: the compose sheet needs no permission.
        ["sms": "granted", "phone": "granted", "notifications": "granted"]
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(permissionResult())
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        call.resolve(permissionResult())
    }

    @objc func listLines(_ call: CAPPluginCall) {
        call.resolve(["lines": []])
    }

    @objc func startGateway(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func stopGateway(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func wake(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        call.resolve([
            "running": false, "online": false, "lastClaimAt": NSNull(), "lastHeartbeatAt": NSNull(),
            "lastError": NSNull(), "queued": 0, "pendingInbound": 0, "lines": [],
        ])
    }

    @objc func compose(_ call: CAPPluginCall) {
        guard let to = call.getString("to"), !to.isEmpty else {
            call.reject("to is required")
            return
        }
        guard MFMessageComposeViewController.canSendText() else {
            call.resolve(["result": "failed"])
            return
        }
        DispatchQueue.main.async {
            if self.pendingCompose != nil {
                call.reject("A message is already open")
                return
            }
            let controller = MFMessageComposeViewController()
            controller.messageComposeDelegate = self
            controller.recipients = [to]
            controller.body = call.getString("body") ?? ""
            self.pendingCompose = call
            self.bridge?.viewController?.present(controller, animated: true)
        }
    }

    public func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
        controller.dismiss(animated: true) {
            let value: String
            switch result {
            case .sent: value = "sent"
            case .cancelled: value = "cancelled"
            default: value = "failed"
            }
            self.pendingCompose?.resolve(["result": value])
            self.pendingCompose = nil
        }
    }
}
