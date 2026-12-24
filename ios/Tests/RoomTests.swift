// On a Mac, from ios/:
// swiftc App/App/ParkRoom.swift Tests/RoomTests.swift -o /tmp/ParkRoomTests
// /tmp/ParkRoomTests
import Foundation

@main
struct RoomTests {
    typealias V = ParkSurface.Vertex
    static func patch(_ kind: ParkSurface.Kind, x: Float = 0, y: Float = 0, half: Float = 1,
                      id: UUID = UUID()) -> ParkSurface {
        ParkSurface(id: id, kind: kind, vertical: false, large: half >= 0.6,
                    center: V(x, y, 0), vertices: [V(x-half, y, -half), V(x+half, y, -half),
                                                   V(x+half, y, half), V(x-half, y, half)])
    }

    static func main() {
        let origin = V.zero
        let floor = patch(.floor)
        let unclassified = patch(.unknown)
        precondition(floor.permitsHit(camera: V(0, 0.5, 2), at: origin))
        precondition(!unclassified.permitsHit(camera: V(0, 0.79, 2), at: origin))
        precondition(unclassified.permitsHit(camera: V(0, 1.4, 2), at: origin))
        precondition(!patch(.table).permitsHit(camera: V(0, 1.4, 2), at: origin))
        precondition(!patch(.seat).permitsHit(camera: V(0, 1.4, 2), at: origin))
        precondition(!patch(.unknown, half: 0.35).permitsHit(camera: V(0, 1.4, 2), at: origin))
        precondition(!floor.permitsHit(camera: V(0, 1.4, 0.5), at: origin))
        precondition(!floor.permitsHit(camera: V(0, 1.4, 4), at: origin))
        precondition(!floor.permitsHit(camera: V(0, 1.4, 2), at: V(2, 0, 0)))
        precondition(ParkRoom.survey([floor, patch(.floor, x: 2, y: -0.23)], previous: floor, point: origin) != nil)
        precondition(ParkRoom.survey([unclassified, patch(.floor, y: -0.73)], previous: unclassified, point: origin) == nil)
        precondition(ParkRoom.survey([floor, patch(.floor, y: -2.8)], previous: floor, point: origin) != nil)
        precondition(ParkRoom.survey([patch(.table, id: floor.id)], previous: floor, point: origin) == nil)
        precondition(ParkRoom.survey([], previous: floor, point: origin) == nil)
        let merged = patch(.unknown, y: 0.02, half: 3)
        precondition(ParkRoom.survey([merged], previous: unclassified, point: origin)?.source.id == merged.id)
        precondition(ParkRoom.survey([patch(.unknown, x: 3)], previous: unclassified, point: origin) == nil)
        precondition(ParkRoom.survey([patch(.floor, y: 0.10)], previous: floor, point: origin) == nil)
        let vertices = (0..<128).map { (i: Int) -> V in
            let a = Float(i) * Float.pi / 64
            return V(cos(a), 0, sin(a)) * 1.5
        }
        let rounded = ParkSurface(id: UUID(), kind: .floor, vertical: false, large: true, center: .zero, vertices: vertices)
        for vertex in vertices {
            let hit = vertex * 0.9998
            let ring = rounded.boundary(limit: 64, keeping: hit)
            let clipped = ParkSurface(id: rounded.id, kind: .floor, vertical: false, large: true, center: .zero, vertices: ring)
            precondition(ring.count <= 64 && clipped.contains(hit))
        }
        let wall = ParkSurface(id: UUID(), kind: .wall, vertical: true, large: true,
                               center: V(0, 0.5, 0.6), vertices: [V(-1, 0, 0.6), V(1, 0, 0.6), V(-1, 1, 0.6)])
        let seat = patch(.seat, y: 0.47, half: 0.3)
        let table = patch(.table, x: 1.5, y: 0.9, half: 0.8)
        let room = ParkRoom.survey([floor, table, wall, seat], previous: floor, point: origin)!
        precondition(room.wallPolygons == [[-1, 0, 0.6, 1, 0, 0.6, -1, 1, 0.6]])
        precondition(room.wallIds == [wall.obstacleID] && wall.obstacleID > 0)
        precondition(room.furnitureIds == [seat.obstacleID, table.obstacleID])
        let crowded = (1...35).map { patch(.seat, x: Float($0) * 0.1, y: 0.47, half: 0.02) }
        let nearby = ParkRoom.survey([floor] + Array(crowded.reversed()), previous: floor, point: origin)!
        precondition(nearby.furniture.count == 24)
        precondition(nearby.furnitureIds == crowded.prefix(24).map { $0.obstacleID })
        precondition(JSONSerialization.isValidJSONObject(nearby.packet))
        print("ParkRoom placement, reclassification, merge, contours, limits and obstacle IDs passed")
    }
}
