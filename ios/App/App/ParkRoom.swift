import Foundation

// Plain world-space data. No camera, ARFrame or CoreVideo buffer is kept in
// the support state or the navigation map.
struct ParkSurface {
    typealias Vertex = SIMD3<Float>
    enum Kind { case floor, unknown, table, seat, wall, other }
    let id: UUID
    let kind: Kind
    let vertical: Bool
    let large: Bool
    let center: Vertex
    let vertices: [Vertex]

    // Stable across surveys of the same AR anchor. Never send the full UUID
    // or use the position in a distance-sorted packet as a surface identity.
    var obstacleID: Int32 {
        let bytes = id.uuid
        let hi = UInt32(bytes.0) << 24 | UInt32(bytes.1) << 16
        let lo = UInt32(bytes.2) << 8 | UInt32(bytes.3)
        return max(1, Int32((hi | lo) & 0x7fff_ffff))
    }

    var supportsWalking: Bool {
        !vertical && (kind == .floor || (kind == .unknown && large))
    }

    func permitsHit(camera: Vertex, at point: Vertex) -> Bool {
        let drop = camera.y - point.y
        let distance = hypot(camera.x - point.x, camera.z - point.z)
        // Unknown surfaces always require explicit confirmation. A child
        // holding the camera lower can still select a confirmed floor.
        return supportsWalking && drop >= (kind == .floor ? 0.5 : 0.8)
            && (0.9...3.6).contains(distance) && contains(point)
    }

    static func cross(_ a: Vertex, _ b: Vertex, _ p: Vertex) -> Float {
        (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)
    }

    // Test the complete contour before thinning. Accept either winding.
    func contains(_ point: Vertex, inset: Float = 0) -> Bool {
        guard !vertical, vertices.count >= 3 else { return false }
        var previous = vertices[vertices.count - 1]
        var positive = false, negative = false
        var twiceArea: Float = 0
        for vertex in vertices {
            let length = hypot(vertex.x - previous.x, vertex.z - previous.z)
            if length > 0.00001 {
                let distance = Self.cross(previous, vertex, point) / length
                if abs(distance) < inset { return false }
                if distance > 0.00001 { positive = true }
                if distance < -0.00001 { negative = true }
                if positive && negative { return false }
                twiceArea += previous.x * vertex.z - previous.z * vertex.x
            }
            previous = vertex
        }
        return abs(twiceArea) >= 0.02
    }

    // Preserve the triangle containing the anchor in a fan triangulation.
    // Uniform subsampling alone can clip the very point ARKit returned.
    func boundary(limit: Int, keeping point: Vertex? = nil) -> [Vertex] {
        let n = vertices.count
        guard n > limit else { return vertices }
        var selected = Set<Int>()
        if let point = point {
            for i in 1..<(n - 1) {
                let a = Self.cross(vertices[0], vertices[i], point)
                let b = Self.cross(vertices[i], vertices[i + 1], point)
                let c = Self.cross(vertices[i + 1], vertices[0], point)
                if min(a, b, c) >= -0.000001 || max(a, b, c) <= 0.000001 {
                    selected = [0, i, i + 1]
                    break
                }
            }
        }
        let budget = limit - selected.count
        for i in 0..<budget { selected.insert(i * n / budget) }
        return selected.sorted().map { vertices[$0] }
    }

    // Distance to the footprint, not its centroid. A long wall crossing a
    // short path has priority even when most of the wall is far away.
    func distanceSquared(to point: Vertex) -> Float {
        if contains(point) { return 0 }
        guard var a = vertices.last else { return .infinity }
        var nearest = Float.infinity
        for b in vertices {
            let dx = b.x - a.x, dz = b.z - a.z
            let x = point.x - a.x, z = point.z - a.z
            let u = max(0, min(1, (x * dx + z * dz) / max(0.000001, dx * dx + dz * dz)))
            let rx = x - dx * u, rz = z - dz * u
            nearest = min(nearest, rx * rx + rz * rz)
            a = b
        }
        return nearest
    }

    func overlaps(_ previous: ParkSurface, at point: Vertex) -> Bool {
        guard abs(center.y - previous.center.y) <= 0.08 && contains(point) else { return false }
        // Require a shared local patch, not just touching corners.
        var common = 0
        for delta in [Vertex(0.09, 0, 0), Vertex(-0.09, 0, 0), Vertex(0, 0, 0.09), Vertex(0, 0, -0.09)] {
            if contains(point + delta) && previous.contains(point + delta) { common += 1 }
        }
        return common >= 2
    }
}

struct ParkRoom {
    let source: ParkSurface
    let floor: [Float]
    let wallPolygons: [[Float]]
    let furniture: [[Float]]
    let wallIds: [Int32]
    let furnitureIds: [Int32]

    // No false lower-floor rejection on a nearby step or in another room.
    // Never switch to a different level to keep a stale placement alive.
    static func survey(_ planes: [ParkSurface], previous: ParkSurface, point: ParkSurface.Vertex) -> ParkRoom? {
        var support: ParkSurface?
        var replacements: [ParkSurface] = []
        for plane in planes where !plane.vertical {
            let dy = plane.center.y - point.y
            if dy < -0.15 && dy >= -1.6 && plane.large && plane.supportsWalking
                && plane.contains(point, inset: 0.04) { return nil }
            if plane.id == previous.id {
                // In particular, reclassification as a table removes the animal.
                guard abs(dy) <= 0.08, plane.supportsWalking, plane.contains(point) else { return nil }
                support = plane
            } else if abs(dy) <= 0.08 && plane.supportsWalking && plane.overlaps(previous, at: point) {
                replacements.append(plane)
            }
        }
        if support == nil {
            support = replacements.first { $0.kind == .floor } ?? replacements.first
        }
        guard let source = support else { return nil }
        let floor = source.boundary(limit: 64, keeping: point).flatMap { [$0.x, $0.z] }
        var obstacles: [(distance: Float, surface: ParkSurface)] = []
        for plane in planes where plane.id != source.id {
            if plane.vertical {
                guard plane.kind == .wall || plane.kind == .unknown || plane.kind == .table || plane.kind == .seat else { continue }
            } else {
                let height = plane.center.y - point.y
                guard height > 0.09, height <= 1.4,
                      plane.kind == .table || plane.kind == .seat || plane.kind == .unknown else { continue }
            }
            let distance = plane.distanceSquared(to: point)
            if distance <= 36 { obstacles.append((distance, plane)) }
        }
        obstacles.sort { $0.distance < $1.distance }
        var walls: [[Float]] = [], furniture: [[Float]] = []
        var wallIds: [Int32] = [], furnitureIds: [Int32] = []
        for (_, surface) in obstacles {
            if surface.vertical {
                guard walls.count < 24 else { continue }
                wallIds.append(surface.obstacleID)
                walls.append(surface.boundary(limit: 24).flatMap { [$0.x, $0.y, $0.z] })
            } else {
                guard furniture.count < 24 else { continue }
                furnitureIds.append(surface.obstacleID)
                furniture.append([surface.center.y] + surface.boundary(limit: 24).flatMap { [$0.x, $0.z] })
            }
        }
        return ParkRoom(source: source, floor: floor, wallPolygons: walls, furniture: furniture,
                        wallIds: wallIds, furnitureIds: furnitureIds)
    }

    var packet: [String: Any] {
        ["floor": floor, "walls": [Float](), "wallPolygons": wallPolygons, "furniture": furniture,
         "wallIds": wallIds, "furnitureIds": furnitureIds]
    }
}
