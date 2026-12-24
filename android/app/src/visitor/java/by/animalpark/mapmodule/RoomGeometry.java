package by.animalpark.mapmodule;

import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** Geometry in world metres. Keep actual convex outlines, including the
 * height at every wall vertex. A bounding box can mask an entire opening. */
final class RoomGeometry {
    static boolean furniture(float aboveAnchor, float width, float depth) {
        return aboveAnchor >= .18f && aboveAnchor <= 1.4f
                && furnitureSize(width, depth);
    }

    static boolean furnitureSize(float width, float depth) {
        return Math.min(width, depth) >= .2f && Math.max(width, depth) >= .3f;
    }

    // ARCore provides ordered pairs of local x,z. For an upright plane,
    // map both tangent and height into world space before sending them.
    static float[] wall(FloatBuffer vertices, float[] m) {
        int count = vertices.remaining() / 2;
        if (count < 3 || Math.hypot(m[4], m[6]) < .9) return null;
        int n = Math.min(24, count);
        float[] result = new float[3 * n];
        float low = Float.POSITIVE_INFINITY, high = Float.NEGATIVE_INFINITY;
        double area = 0;
        float firstX = 0, firstZ = 0, prevX = 0, prevZ = 0;
        for (int i = 0; i < n; i++) {
            int offset = vertices.position() + 2 * (i * count / n);
            float x = vertices.get(offset), z = vertices.get(offset + 1);
            if (!Float.isFinite(x) || !Float.isFinite(z)) return null;
            result[i*3] = m[0] * x + m[8] * z + m[12];
            result[i*3+1] = m[1] * x + m[9] * z + m[13];
            result[i*3+2] = m[2] * x + m[10] * z + m[14];
            low = Math.min(low, result[i*3+1]);
            high = Math.max(high, result[i*3+1]);
            if (i == 0) { firstX = x; firstZ = z; }
            else area += prevX * z - prevZ * x;
            prevX = x; prevZ = z;
        }
        area += prevX * firstZ - prevZ * firstX;
        return high - low >= .18f && Math.abs(area) >= .08 ? result : null;
    }

    static float[] polygon(FloatBuffer vertices, float[] m, boolean furniture) {
        int count = vertices.remaining() / 2;
        if (count < 3) return null;
        int n = Math.min(count, furniture ? 16 : 32);
        int start = furniture ? 1 : 0;
        float[] result = new float[2 * n + start];
        if (furniture) result[0] = m[13];
        double twiceArea = 0;
        for (int i = 0; i < n; i++) {
            int offset = vertices.position() + 2 * (i * count / n);
            float x = vertices.get(offset), z = vertices.get(offset + 1);
            int k = start + i * 2;
            result[k] = m[0] * x + m[8] * z + m[12];
            result[k + 1] = m[2] * x + m[10] * z + m[14];
            if (i > 0) twiceArea += result[k - 2] * result[k + 1] - result[k - 1] * result[k];
        }
        twiceArea += result[result.length - 2] * result[start + 1] - result[result.length - 1] * result[start];
        if (!Double.isFinite(twiceArea) || Math.abs(twiceArea) < (furniture ? .08 : .8)) return null;
        return result;
    }

    // A decimated polygon can trim an edge. Never report a floor that excludes the anchor.
    static boolean contains(float[] floor, float[] point) {
        boolean positive = false, negative = false;
        for (int i = 0; i < floor.length; i += 2) {
            int j = (i + 2) % floor.length;
            float side = (floor[j] - floor[i]) * (point[2] - floor[i + 1])
                - (floor[j + 1] - floor[i + 1]) * (point[0] - floor[i]);
            positive |= side > .0001f;
            negative |= side < -.0001f;
            if (positive && negative) return false;
        }
        return positive || negative;
    }


    // Distances to the closest actual edge. A long wall or large table can
    // be right next to the anchor while its centre is many metres away.
    static double distanceSquared(float[] shape, boolean upright, float[] point) {
        int start = upright ? 0 : 1, step = upright ? 3 : 2;
        double distance = Double.POSITIVE_INFINITY;
        boolean positive = false, negative = false;
        for (int i = start, j = shape.length - step; i < shape.length; j = i, i += step) {
            double dx = shape[i] - shape[j], dz = shape[i + step - 1] - shape[j + step - 1];
            double x = point[0] - shape[j], z = point[2] - shape[j + step - 1];
            double side = dx * z - dz * x;
            positive |= side > .0001;
            negative |= side < -.0001;
            double norm = dx*dx + dz*dz;
            double along = norm > 0 ? Math.min(1, Math.max(0, (x*dx + z*dz) / norm)) : 0;
            x -= dx*along; z -= dz*along;
            distance = Math.min(distance, x*x + z*z);
        }
        if (!upright && positive != negative) return 0;
        return distance;
    }

    record Shape(int id, float[] polygon) {}
    private record Ranked(double distance, Shape shape) {}

    static List<Shape> nearest(List<Shape> shapes, boolean upright, float[] point, int limit) {
        List<Ranked> ranked = new ArrayList<>();
        for (Shape entry : shapes) {
            float[] shape = entry.polygon;
            if (upright) {
                float low = Float.POSITIVE_INFINITY, high = Float.NEGATIVE_INFINITY;
                for (int i = 1; i < shape.length; i += 3) {
                    low = Math.min(low, shape[i]); high = Math.max(high, shape[i]);
                }
                if (low > point[1] + 2 || high < point[1] + .05f) continue;
            } else if (shape[0] - point[1] < .18f || shape[0] - point[1] > 1.4f) continue;
            double distance = distanceSquared(shape, upright, point);
            if (distance <= 36) ranked.add(new Ranked(distance, entry));
        }
        ranked.sort(Comparator.comparingDouble(Ranked::distance)
                .thenComparingInt(r -> r.shape.id));
        List<Shape> result = new ArrayList<>();
        for (int i = 0; i < Math.min(limit, ranked.size()); i++) result.add(ranked.get(i).shape);
        return result;
    }
}
