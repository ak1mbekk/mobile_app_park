import ARKit
import AVFoundation
import Capacitor
import CoreVideo
import QuartzCore
import SceneKit
import UIKit
import WebKit
import simd

private func isCameraPage(_ url: URL?) -> Bool {
    guard let url = url, let page = URLComponents(url: url, resolvingAgainstBaseURL: false),
          page.scheme == "capacitor", page.host == "localhost", page.port == nil,
          page.user == nil, page.password == nil, page.percentEncodedPath == "/demo/ar-animals.html",
          page.percentEncodedFragment == "camera" else { return false }

    // Reject duplicate and encoded keys. URLSearchParams would otherwise decode
    // them and potentially select a different animal from the native check.
    var selected = false
    for part in (page.percentEncodedQuery ?? "").split(separator: "&") {
        let pair = part.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
        guard !pair[0].contains("%") else { return false }
        if pair[0] == "animal" {
            guard !selected, pair.count == 2,
                  ["raccoon", "caracal", "capybara"].contains(String(pair[1])) else { return false }
            selected = true
        }
    }
    return true // A bare #camera is the legacy raccoon link.
}

// Capacitor's default UI delegate grants every getUserMedia request. Constrain
// the video fallback too, forwarding alerts, links and prompts to Capacitor.
final class ParkCameraPolicy: NSObject {
    private let original: NSObject

    init(forwardingTo original: NSObject) {
        self.original = original
        super.init()
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || original.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        original.responds(to: selector) ? original : super.forwardingTarget(for: selector)
    }
}

extension ParkCameraPolicy: WKUIDelegate {
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
        let allowed = type == .camera && frame.isMainFrame && origin.protocol == "capacitor"
            && origin.host == "localhost" && origin.port == 0 && isCameraPage(webView.url)
            && webView.window?.windowScene?.activationState == .foregroundActive
        decisionHandler(allowed ? .grant : .deny)
    }
}

@objc(ParkARPlugin)
final class ParkARPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ParkARPlugin"
    let jsName = "ParkAR"
    let pluginMethods: [CAPPluginMethod] = ["start", "frame", "reset", "stop"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    @MainActor private lazy var tracker = ParkARSession()

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.tracker.start(call, in: self.bridge?.webView) }
    }

    @objc func frame(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.tracker.frame(call) }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.tracker.reset(call) }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let id = call.getString("id"), id == self.tracker.id { self.tracker.finish() }
            call.resolve()
        }
    }

    @MainActor func leaveCamera() { tracker.finish() }
}

@MainActor
private final class ParkARSession: NSObject, ARSCNViewDelegate {
    private(set) var id: String?
    private var pending: CAPPluginCall?
    private var camera: ARSCNView?
    private weak var browser: WKWebView?
    private var observations: [NSKeyValueObservation] = []
    private var restoreBackground: (() -> Void)?
    private var watchdog: Timer?
    private let sampler = DispatchQueue(label: "by.animalpark.room", qos: .userInitiated)
    private var sampling: UUID?
    private var lastPoll: TimeInterval = 0
    private var lastFrameTime: TimeInterval?
    private var lastFreshImage: TimeInterval = 0
    private var frameFailure: String?
    private var placement: Placement?
    private var candidate: FloorHit?

    func start(_ call: CAPPluginCall, in web: WKWebView?) {
        guard let requested = call.getString("id"), requested.utf8.count == 32,
              requested.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }),
              let web = web, let url = web.url, isCameraPage(url),
              let windowScene = web.window?.windowScene, windowScene.activationState == .foregroundActive else {
            call.reject("Camera page is not active", "STALE")
            return
        }
        finish()
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        guard status != .denied && status != .restricted else {
            call.reject("Camera access denied", "DENIED")
            return
        }
        guard ARWorldTrackingConfiguration.isSupported else {
            call.resolve(["mode": "camera"])
            return
        }

        id = requested
        browser = web
        pending = call
        // Same-document pushState, reload and a WebKit process restart all
        // invalidate the original page, even if JS cannot dispatch pagehide.
        observations = [
            web.observe(\.url, options: [.new]) { [weak self] _, change in
                if (change.newValue ?? nil) != url {
                    DispatchQueue.main.async { self?.leave(requested) }
                }
            },
            web.observe(\.isLoading, options: [.new]) { [weak self] _, change in
                if change.newValue == true {
                    DispatchQueue.main.async { self?.leave(requested) }
                }
            }
        ]
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(background(_:)), name: UIScene.didEnterBackgroundNotification, object: windowScene)
        center.addObserver(self, selector: #selector(background(_:)), name: UIScene.didDisconnectNotification, object: windowScene)
        center.addObserver(self, selector: #selector(inactive(_:)), name: UIScene.willDeactivateNotification, object: windowScene)
        center.addObserver(self, selector: #selector(foreground(_:)), name: UIScene.didActivateNotification, object: windowScene)
        if status == .notDetermined {
            AVCaptureDevice.requestAccess(for: .video) { [weak self] allowed in
                DispatchQueue.main.async {
                    guard let self = self, self.pending === call else { return }
                    if allowed { self.activate() } else { self.finish("DENIED") }
                }
            }
        } else {
            activate()
        }
    }

    private func leave(_ requested: String) {
        if id == requested { finish() }
    }

    @objc private func background(_ notification: Notification) { finish() }
    @objc private func foreground(_ notification: Notification) { activate() }

    @objc private func inactive(_ notification: Notification) {
        // The system camera permission sheet itself makes the app inactive.
        if camera != nil || frameFailure != nil { finish() }
    }

    private func activate() {
        guard let call = pending else { return }
        guard let web = browser, isCameraPage(web.url), let container = web.superview,
              let scene = web.window?.windowScene else {
            finish()
            return
        }
        guard scene.activationState == .foregroundActive else { return }
        let authorization = AVCaptureDevice.authorizationStatus(for: .video)
        if authorization == .notDetermined { return }
        guard authorization == .authorized else { finish("DENIED"); return }

        let view = ARSCNView(frame: web.frame)
        camera = view
        view.isUserInteractionEnabled = false
        view.delegate = self
        view.scene = SCNScene()
        view.translatesAutoresizingMaskIntoConstraints = false
        container.insertSubview(view, belowSubview: web)
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: web.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: web.trailingAnchor),
            view.topAnchor.constraint(equalTo: web.topAnchor),
            view.bottomAnchor.constraint(equalTo: web.bottomAnchor)
        ])
        container.layoutIfNeeded()
        let opaque = web.isOpaque
        let color = web.backgroundColor
        let scrollColor = web.scrollView.backgroundColor
        let pageColor = web.underPageBackgroundColor
        restoreBackground = { [weak web] in
            web?.isOpaque = opaque
            web?.backgroundColor = color
            web?.scrollView.backgroundColor = scrollColor
            web?.underPageBackgroundColor = pageColor
        }
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.underPageBackgroundColor = .clear

        let configuration = ARWorldTrackingConfiguration()
        configuration.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsFrameSemantics(.smoothedSceneDepth) {
            configuration.frameSemantics.insert(.smoothedSceneDepth)
        } else if ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) {
            configuration.frameSemantics.insert(.sceneDepth)
        }
        view.session.run(configuration)
        lastPoll = CACurrentMediaTime()
        lastFrameTime = nil
        lastFreshImage = lastPoll
        watchdog = Timer.scheduledTimer(timeInterval: 1, target: self, selector: #selector(checkCamera(_:)), userInfo: nil, repeats: true)
        pending = nil
        call.resolve(["mode": "tracked"])
    }

    @objc private func checkCamera(_ timer: Timer) {
        let now = CACurrentMediaTime()
        if let stamp = camera?.session.currentFrame?.timestamp, stamp != lastFrameTime {
            lastFrameTime = stamp
            lastFreshImage = now
        }
        if !isCameraPage(browser?.url) || browser?.window == nil || now - lastPoll > 15 {
            finish()
        } else if camera != nil && now - lastFreshImage > 5 {
            frameFailure = "CAMERA_LOST"
            releaseCamera()
        }
    }

    func finish(_ code: String = "STALE") {
        guard id != nil else { return }
        id = nil
        observations.removeAll()
        NotificationCenter.default.removeObserver(self)
        watchdog?.invalidate()
        watchdog = nil
        releaseCamera()
        frameFailure = nil
        browser = nil
        let call = pending
        pending = nil
        call?.reject(code == "DENIED" ? "Camera access denied" : "Camera request cancelled", code)
    }

    private func releaseCamera() {
        camera?.delegate = nil
        camera?.session.pause()
        camera?.removeFromSuperview()
        camera = nil
        sampling = nil
        placement = nil
        candidate = nil
        restoreBackground?()
        restoreBackground = nil
    }

    nonisolated func session(_ session: ARSession, didFailWithError error: Error) {
        let denied = (error as? ARError)?.code == .cameraUnauthorized
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.camera?.session === session else { return }
            // Release the device first. Keep only the session ID and its error
            // until the next JS poll, stop, navigation or background transition.
            self.frameFailure = denied ? "DENIED" : "CAMERA_LOST"
            self.releaseCamera()
        }
    }

    nonisolated func sessionWasInterrupted(_ session: ARSession) {
        DispatchQueue.main.async { [weak self] in
            if self?.camera?.session === session { self?.finish() }
        }
    }

    private func activeView(_ call: CAPPluginCall) -> ARSCNView? {
        guard let requested = call.getString("id"), requested == id, pending == nil else {
            call.reject("AR session ended", "STALE")
            return nil
        }
        guard isCameraPage(browser?.url), browser?.window?.windowScene?.activationState == .foregroundActive else {
            finish()
            call.reject("AR session no longer visible", "STALE")
            return nil
        }
        if let failure = frameFailure {
            let code = AVCaptureDevice.authorizationStatus(for: .video) == .authorized ? failure : "DENIED"
            finish()
            call.reject("ARKit stopped capturing video", code)
            return nil
        }
        guard let view = camera else {
            finish()
            call.reject("AR session ended", "STALE")
            return nil
        }
        lastPoll = CACurrentMediaTime()
        return view
    }

    func reset(_ call: CAPPluginCall) {
        guard let view = activeView(call) else { return }
        sampling = nil
        discardPlacement(view)
        call.resolve()
    }

    // The bridge serializes the payload in resolve(). Give expensive JSON work
    // and depth conversion the same private queue. One probe may be outstanding.
    private func respond(_ call: CAPPluginCall, _ result: PluginCallResultData) {
        sampler.async { call.resolve(result) }
    }

    private func discardPlacement(_ view: ARSCNView) {
        if let anchor = placement?.anchor { view.session.remove(anchor: anchor) }
        placement = nil
        candidate = nil
    }

    func frame(_ call: CAPPluginCall) {
        guard let scene = activeView(call) else { return }
        guard sampling == nil else { call.resolve(["tracking": false]); return }
        let now = CACurrentMediaTime()
        guard let frame = scene.session.currentFrame else {
            candidate = nil
            call.resolve(["tracking": false])
            return
        }
        // Polls can arrive forever even if the camera stops delivering images.
        if lastFrameTime != frame.timestamp {
            lastFrameTime = frame.timestamp
            lastFreshImage = now
        }
        let viewport = scene.bounds.size
        guard now - lastFreshImage < 0.3, case .normal = frame.camera.trackingState,
              let orientation = scene.window?.windowScene?.interfaceOrientation, orientation != .unknown,
              let webSize = browser?.bounds.size, viewport.width > 0, viewport.height > 0,
              abs(viewport.width - webSize.width) < 1, abs(viewport.height - webSize.height) < 1 else {
            candidate = nil
            call.resolve(["tracking": false])
            return
        }
        let camera = frame.camera
        let eye = camera.transform.columns.3
        let near: Float = 0.03, far: Float = 50
        var projection = camera.projectionMatrix(for: orientation, viewportSize: viewport,
                                                 zNear: CGFloat(near), zFar: CGFloat(far))
        // Preserve the camera intrinsics and use WebGL clip space.
        projection.columns.2.z = -(far + near) / (far - near)
        projection.columns.3.z = -(2 * far * near) / (far - near)
        let pose: PluginCallResultData = [
            "tracking": true, "projection": values(projection), "view": values(camera.viewMatrix(for: orientation)),
            "eye": [eye.x, eye.y, eye.z]
        ]
        if placement == nil { placeIfStable(in: scene, frame: frame, eye: eye) }
        guard let placed = placement else { respond(call, pose); return }
        let stamp = frame.timestamp
        let anchors = frame.anchors
        let live = anchors.first { $0.identifier == placed.anchor.identifier }
        // A newly added anchor appears in a subsequent frame. Never continue
        // using a detached anchor indefinitely.
        if live == nil && (placed.seen || stamp - placed.createdAt > 0.45) {
            discardPlacement(scene)
            respond(call, pose)
            return
        }
        if live != nil { placement?.seen = true }
        let position = (live ?? placed.anchor).transform.columns.3
        let point = SIMD3<Float>(position.x, position.y, position.z)
        let mapDue = stamp - placed.lastRoom >= 0.32
        let depthDue = stamp - placed.lastDepth >= 0.095
        var tracked = pose
        tracked["anchor"] = [point.x, point.y, point.z]
        tracked["needsConfirmation"] = placed.needsConfirmation
        if depthDue { placement?.lastDepth = stamp }
        let input = depthDue ? DepthInput(frame, orientation: orientation, viewport: viewport) : nil
        guard mapDue || input != nil else { respond(call, tracked); return }

        // Copy immutable anchors and plane transforms, never an ARFrame. The
        // worker retains at most one pair of depth and confidence buffers.
        let token = UUID()
        sampling = token
        let previous = placed.source
        let packet = tracked
        let snapshot = mapDue ? anchors : []
        let captured = stamp <= now && now - stamp < 60 ? stamp : lastFreshImage
        sampler.async { [weak self] in
            let planes = snapshot.compactMap { anchor -> ParkSurface? in
                guard let plane = anchor as? ARPlaneAnchor else { return nil }
                return ParkSurface(plane: plane)
            }
            let survey = mapDue ? ParkRoom.survey(planes, previous: previous, point: point) : nil
            let depth = input?.sample()
            DispatchQueue.main.async { [weak self] in
                guard let self = self else {
                    call.reject("Session no longer current", "STALE")
                    return
                }
                guard let current = self.activeView(call) else { return }
                guard self.sampling == token else {
                    call.reject("Session no longer current", "STALE")
                    return
                }
                self.sampling = nil
                guard current.window?.windowScene?.interfaceOrientation == orientation,
                      current.bounds.size == viewport else { call.resolve(["tracking": false]); return }
                var answer = packet
                if mapDue {
                    guard let map = survey else {
                        // Surface lost or reclassified. Send an explicit empty
                        // placement before a new stable hit can be selected.
                        self.discardPlacement(current)
                        self.respond(call, pose)
                        return
                    }
                    self.placement?.source = map.source
                    self.placement?.lastRoom = stamp
                    if map.source.kind == .unknown {
                        self.placement?.needsConfirmation = true
                        answer["needsConfirmation"] = true
                    }
                    answer["room"] = map.packet
                }
                let age = max(0, CACurrentMediaTime() - captured)
                if var depth = depth, age <= 0.12 {
                    depth["ageMs"] = age * 1000
                    answer["depth"] = depth
                }
                self.respond(call, answer)
            }
        }
    }

    private func values(_ matrix: simd_float4x4) -> [Float] {
        let (a, b, c, d) = matrix.columns
        return [a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w, d.x, d.y, d.z, d.w]
    }

    private struct FloorHit {
        let plane: UUID
        let start: TimeInterval
        let origin: SIMD3<Float>
        var last: TimeInterval
    }

    private struct Placement {
        let anchor: ARAnchor
        var source: ParkSurface
        let createdAt: TimeInterval
        var needsConfirmation: Bool
        var seen = false
        var lastRoom = -TimeInterval.infinity
        var lastDepth = -TimeInterval.infinity
    }

    private func placeIfStable(in scene: ARSCNView, frame: ARFrame, eye: SIMD4<Float>) {
        let time = frame.timestamp
        let center = CGPoint(x: scene.bounds.midX, y: scene.bounds.midY)
        guard let query = scene.raycastQuery(from: center, allowing: .existingPlaneGeometry, alignment: .any),
              let hit = scene.session.raycast(query).first, let plane = hit.anchor as? ARPlaneAnchor,
              plane.alignment == .horizontal else {
            candidate = nil
            return
        }
        let p = hit.worldTransform.columns.3
        let point = SIMD3<Float>(p.x, p.y, p.z)
        let delay: TimeInterval
        switch plane.classification {
        case .floor: delay = 0.4
        case .none(_): delay = 0.65
        default: candidate = nil; return
        }
        guard let previous = candidate, previous.plane == plane.identifier, time >= previous.last,
              time - previous.last <= 0.2, simd_distance(previous.origin, point) <= 0.14,
              abs(previous.origin.y - point.y) <= 0.04 else {
            candidate = FloorHit(plane: plane.identifier, start: time, origin: point, last: time)
            return
        }
        candidate?.last = time
        guard time - previous.start >= delay else { return }
        candidate = nil
        guard let surface = ParkSurface(plane: plane),
              surface.permitsHit(camera: SIMD3<Float>(eye.x, eye.y, eye.z), at: point) else { return }
        // The first mandatory survey validates the lower floor before the
        // bridge exposes this placement. Unknown surfaces require user input.
        let anchor = ARAnchor(transform: hit.worldTransform)
        scene.session.add(anchor: anchor)
        placement = Placement(anchor: anchor, source: surface, createdAt: time,
                              needsConfirmation: surface.kind == .unknown)
    }
}

private extension ParkSurface {
    init?(plane: ARPlaneAnchor) {
        let transform = plane.transform
        let mid = transform * SIMD4<Float>(plane.center, 1)
        let kind: Kind
        switch plane.classification {
        case .floor: kind = .floor
        case .table: kind = .table
        case .wall: kind = .wall
        case .seat: kind = .seat
        case .none(_): kind = .unknown
        default: kind = .other
        }
        let extent: SIMD2<Float>
        if #available(iOS 16.0, *) {
            extent = SIMD2<Float>(plane.planeExtent.width, plane.planeExtent.height)
        } else {
            extent = SIMD2<Float>(plane.extent.x, plane.extent.z)
        }
        let large = min(extent.x, extent.y) >= 0.8 && max(extent.x, extent.y) >= 1.2
        let vertices = plane.geometry.boundaryVertices.map { local -> Vertex in
            let world = transform * SIMD4<Float>(local, 1)
            return Vertex(world.x, world.y, world.z)
        }
        guard mid.x.isFinite, mid.y.isFinite, mid.z.isFinite, vertices.count >= 3,
              vertices.allSatisfy({ $0.x.isFinite && $0.y.isFinite && $0.z.isFinite }) else { return nil }
        self.init(id: plane.identifier, kind: kind, vertical: plane.alignment == .vertical,
                  large: large, center: Vertex(mid.x, mid.y, mid.z), vertices: vertices)
    }
}

// The depth image is sampled in normalized camera coordinates. The display
// transform includes the ARSCNView's rotation and aspect-fill crop.
private struct DepthInput {
    let buffer: CVPixelBuffer
    let confidenceBuffer: CVPixelBuffer?
    let viewport: CGSize
    let inverse: CGAffineTransform

    init?(_ frame: ARFrame, orientation: UIInterfaceOrientation, viewport: CGSize) {
        guard let depth = frame.smoothedSceneDepth ?? frame.sceneDepth else { return nil }
        buffer = depth.depthMap
        confidenceBuffer = depth.confidenceMap
        self.viewport = viewport
        inverse = frame.displayTransform(for: orientation, viewportSize: viewport).inverted()
    }

    func sample() -> PluginCallResultData? {
        let format = CVPixelBufferGetPixelFormatType(buffer)
        let width = CVPixelBufferGetWidth(buffer)
        let height = CVPixelBufferGetHeight(buffer)
        let pitch = CVPixelBufferGetBytesPerRow(buffer) / MemoryLayout<Float>.stride
        guard format == kCVPixelFormatType_DepthFloat32 || format == kCVPixelFormatType_OneComponent32Float,
              width > 0, height > 0, pitch >= width,
              CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let pixels = CVPixelBufferGetBaseAddress(buffer)?.assumingMemoryBound(to: Float.self) else { return nil }

        var confidence: CVPixelBuffer?
        if let map = confidenceBuffer, CVPixelBufferGetPixelFormatType(map) == kCVPixelFormatType_OneComponent8,
           CVPixelBufferGetWidth(map) == width, CVPixelBufferGetHeight(map) == height,
           CVPixelBufferGetBytesPerRow(map) >= width,
           CVPixelBufferLockBaseAddress(map, .readOnly) == kCVReturnSuccess {
            confidence = map
        }
        defer { if let map = confidence { CVPixelBufferUnlockBaseAddress(map, .readOnly) } }
        let quality = confidence.flatMap { CVPixelBufferGetBaseAddress($0)?.assumingMemoryBound(to: UInt8.self) }
        let qualityPitch = confidence.map { CVPixelBufferGetBytesPerRow($0) } ?? 0
        let scale = min(128 / max(viewport.width, viewport.height),
                        sqrt(8960 / (viewport.width * viewport.height)))
        let w = max(1, Int((viewport.width * scale).rounded()))
        let h = max(1, Int((viewport.height * scale).rounded()))
        var mm = [UInt16](repeating: 0, count: w * h)
        for row in 0..<h {
            let v = (CGFloat(row) + 0.5) / CGFloat(h)
            for column in 0..<w {
                let u = (CGFloat(column) + 0.5) / CGFloat(w)
                let uv = CGPoint(x: u, y: v).applying(inverse)
                guard uv.x >= 0, uv.y >= 0, uv.x < 1, uv.y < 1 else { continue }
                let x = Int(uv.x * CGFloat(width)), y = Int(uv.y * CGFloat(height))
                if let quality = quality, quality[y * qualityPitch + x] == UInt8(ARConfidenceLevel.low.rawValue) { continue }
                let metres = pixels[y * pitch + x]
                guard metres.isFinite, metres >= 0.001, metres <= 65.535 else { continue }
                mm[row * w + column] = UInt16((metres * 1000).rounded()).littleEndian
            }
        }
        let encoded = mm.withUnsafeBytes { Data($0).base64EncodedString() }
        return ["w": w, "h": h, "mm": encoded]
    }
}
