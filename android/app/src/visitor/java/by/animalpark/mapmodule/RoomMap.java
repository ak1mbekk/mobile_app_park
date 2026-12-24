package by.animalpark.mapmodule;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.ar.core.Plane;
import com.google.ar.core.TrackingState;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.HashMap;
import java.util.Map;

/** Geometry snapshots are immutable between scans. Planes are used only as
 * ARCore identity keys. Their native identifiers are never sent to the UI. */
final class RoomMap {
    private record Support(float y, float[] boundary) {}
    private final List<Support> supports = new ArrayList<>();
    private final List<RoomGeometry.Shape> walls = new ArrayList<>(), furniture = new ArrayList<>();
    private long timestamp;
    private static final class Id {
        final int value;
        int seen;
        Id(int value) { this.value = value; }
    }

    private final Map<Object, Id> identities = new HashMap<>();
    private int sequence, generation;

    int idFor(Object plane) {
        Id entry = identities.computeIfAbsent(plane, ignored -> new Id(++sequence));
        entry.seen = generation;
        return entry.value;
    }

    void reset() {
        invalidate();
        identities.clear();
    }

    boolean due(long time, boolean placed) {
        return timestamp == 0 || time < timestamp || time - timestamp >= (placed ? 350_000_000L : 250_000_000L);
    }

    void invalidate() { timestamp = 0; }

    void scan(Collection<Plane> planes, long time, boolean placed) {
        supports.clear(); walls.clear(); furniture.clear();
        generation++;
        // Keep identities through transient losses, not entire visits.
        identities.values().removeIf(id -> generation - id.seen > 12);
        float[] matrix = new float[16];
        for (Plane plane : planes) {
            if (plane.getTrackingState() != TrackingState.TRACKING || plane.getSubsumedBy() != null) continue;
            Plane.Type type = plane.getType();
            if (type == Plane.Type.HORIZONTAL_UPWARD_FACING) {
                boolean floor = StableFloorHit.largeEnough(plane.getExtentX(), plane.getExtentZ());
                if (!floor && (!placed || !RoomGeometry.furnitureSize(plane.getExtentX(), plane.getExtentZ()))) continue;
                plane.getCenterPose().toMatrix(matrix, 0);
                if (floor) addSupport(matrix[13], RoomGeometry.polygon(plane.getPolygon(), matrix, false));
                if (placed) {
                    float[] item = RoomGeometry.polygon(plane.getPolygon(), matrix, true);
                    if (item != null) furniture.add(new RoomGeometry.Shape(idFor(plane), item));
                }
            } else if (placed && type == Plane.Type.VERTICAL) {
                plane.getCenterPose().toMatrix(matrix, 0);
                float[] wall = RoomGeometry.wall(plane.getPolygon(), matrix);
                if (wall != null) walls.add(new RoomGeometry.Shape(idFor(plane), wall));
            }
        }
        timestamp = time;
    }

    void addSupport(float y, float[] boundary) {
        if (boundary != null) supports.add(new Support(y, boundary));
    }

    boolean raised(float[] position) {
        // Reject a table if a mapped floor is directly under it. A sunken
        // entrance or an adjacent lower stair is not evidence at this spot.
        for (Support surface : supports) {
            float drop = position[1] - surface.y;
            if (drop > .25f && drop <= 1.6f && RoomGeometry.contains(surface.boundary, position)) return true;
        }
        return false;
    }

    float[] floorAt(float[] position) {
        float[] floor = null;
        float error = .10f;
        for (Support surface : supports) {
            float delta = Math.abs(surface.y - position[1]);
            if (delta <= error && RoomGeometry.contains(surface.boundary, position)) {
                floor = surface.boundary;
                error = delta;
            }
        }
        return floor;
    }

    boolean accepts(float[] eye, float[] point, float width, float depth) {
        return StableFloorHit.largeEnough(width, depth) && StableFloorHit.inReach(eye, point)
                && floorAt(point) != null && !raised(point);
    }

    private static void append(JSObject packet, String key, String idsKey, List<RoomGeometry.Shape> nearest) {
        JSArray polygons = new JSArray(), ids = new JSArray();
        for (RoomGeometry.Shape shape : nearest) {
            polygons.put(JSArray.from(shape.polygon()));
            ids.put(shape.id());
        }
        packet.put(key, polygons).put(idsKey, ids);
    }

    JSObject describe(float[] position) {
        float[] floor = floorAt(position);
        JSObject packet = new JSObject().put("floor", floor == null ? new JSArray() : JSArray.from(floor))
                .put("walls", new JSArray());
        append(packet, "wallPolygons", "wallIds", RoomGeometry.nearest(walls, true, position, 20));
        append(packet, "furniture", "furnitureIds", RoomGeometry.nearest(furniture, false, position, 16));
        return packet;
    }
}
