import Capacitor
import UIKit
import WebKit

final class VisitorBridgeViewController: CAPBridgeViewController {
    private let parkAR = ParkARPlugin()
    private var cameraPolicy: ParkCameraPolicy?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(ParkStickersPlugin())
        bridge?.registerPluginInstance(parkAR)
        if let web = webView, let original = web.uiDelegate as? NSObject {
            let policy = ParkCameraPolicy(forwardingTo: original)
            cameraPolicy = policy
            web.uiDelegate = policy
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        parkAR.leaveCamera()
        super.viewWillDisappear(animated)
    }
}

@objc(ParkStickersPlugin)
final class ParkStickersPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "ParkStickersPlugin"
    let jsName = "ParkStickers"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise)]

    private var pending: CAPPluginCall?
    // Never accept a path, data or URL from JavaScript. Export only a bundled reward.
    private static let stickers: Set<String> = [
        "raccoon-hello.webp", "raccoon-love.webp", "raccoon-sleep.webp", "raccoon-walk.webp",
        "raccoon-laugh.webp", "raccoon-what.webp", "raccoon-not-me.webp",
        "raccoon-morning.webp", "raccoon-running.webp", "raccoon-where.webp",
        "caracal-hello.webp", "caracal-love.webp", "caracal-sleep.webp", "caracal-walk.webp",
        "caracal-slyshal.webp", "caracal-osuzhdayu.webp", "caracal-denyak-net.webp",
        "caracal-ya-vsyo.webp", "caracal-shlyopnu.webp", "caracal-pon.webp",
        "capybara-hello.webp", "capybara-love.webp", "capybara-sleep.webp", "capybara-walk.webp",
        "capybara-mne-po-kayfu.webp", "capybara-kapibardak.webp", "capybara-uzhe-lechu.webp",
        "capybara-ya-v-resurse.webp", "capybara-popodrobnee.webp", "capybara-reshaem-vopros.webp"
    ]

    @objc func save(_ call: CAPPluginCall) {
        guard let filename = call.getString("filename"), Self.stickers.contains(filename),
              let asset = Bundle.main.url(forResource: filename, withExtension: nil,
                                          subdirectory: "public/demo/assets/ar") else {
            call.reject("Unknown sticker")
            return
        }
        DispatchQueue.main.async {
            guard self.pending == nil,
                  let url = self.bridge?.webView?.url,
                  let page = URLComponents(url: url, resolvingAgainstBaseURL: false),
                  page.scheme == "capacitor", page.host == "localhost", page.port == nil,
                  page.user == nil, page.password == nil, page.percentEncodedPath == "/demo/ar-animals.html",
                  let presenter = self.bridge?.viewController, presenter.viewIfLoaded?.window != nil,
                  presenter.presentedViewController == nil else {
                call.reject("Sticker export unavailable")
                return
            }
            self.pending = call
            let picker = UIDocumentPickerViewController(forExporting: [asset], asCopy: true)
            picker.delegate = self
            picker.isModalInPresentation = true
            presenter.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        defer { pending = nil }
        guard !urls.isEmpty else {
            pending?.reject("Could not save sticker")
            return
        }
        pending?.resolve(["status": "saved"])
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pending?.resolve(["status": "cancelled"])
        pending = nil
    }
}
