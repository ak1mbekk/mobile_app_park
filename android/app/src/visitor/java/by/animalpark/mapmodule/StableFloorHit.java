package by.animalpark.mapmodule;

/** Metric reach and stable dwell. ARCore does not classify floor, so a dwell
 * proposes an anchor for confirmation by the visitor. It never accepts a
 * particular floor height just because it is the lowest one in view. */
final class StableFloorHit {
    private Object plane;
    private float x, y, z;
    private long since, last;

    static boolean inReach(float[] eye, float[] point) {
        double distance = Math.hypot(point[0] - eye[0], point[2] - eye[2]);
        float drop = eye[1] - point[1];
        // Children may hold the phone below adult waist height. A high desk
        // is filtered by mapped support underneath, then by confirmation.
        return distance >= .9f && distance <= 3.6f && Float.isFinite(drop) && drop >= .50f && drop <= 3f;
    }

    static boolean largeEnough(float width, float depth) {
        return Float.isFinite(width) && Float.isFinite(depth)
            && Math.min(width, depth) >= .8f && Math.max(width, depth) >= 1.2f;
    }

    void clear() { plane = null; }

    boolean stable(Object surface, float[] point, long timestampNs) {
        if (!surface.equals(plane) || timestampNs < last || timestampNs - last > 180_000_000L
                || Math.hypot(point[0] - x, point[2] - z) > .13 || Math.abs(point[1] - y) > .035f) {
            plane = surface;
            x = point[0];
            y = point[1];
            z = point[2];
            since = timestampNs;
        }
        last = timestampNs;
        return timestampNs - since >= 400_000_000L;
    }
}
