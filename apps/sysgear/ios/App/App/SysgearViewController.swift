import Capacitor
import UIKit

/// The app's bridge view controller (Main.storyboard): registers the app's own plugin, `SysgearSms`.
class SysgearViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SysgearSmsPlugin())
    }
}
