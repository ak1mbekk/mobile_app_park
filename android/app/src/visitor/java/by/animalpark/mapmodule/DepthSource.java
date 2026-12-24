package by.animalpark.mapmodule;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import com.google.ar.core.exceptions.NotYetAvailableException;

/** GL-thread only. Neither images nor their native buffers survive a read. */
final class DepthSource {
    private DepthGrid grid;
    private long lastAttempt, lastImage;
    private long offsetNs = Long.MAX_VALUE;
    private long captureNs;

    void invalidateGeometry() {
        grid = null;
        offsetNs = Long.MAX_VALUE;
    }

    // Frame and Image timestamps describe the originating camera exposure.
    // Reject a previous image, even if it is newer than our last 10 Hz poll.
    static boolean paired(long frame, long depth, long previous) {
        return depth > 0 && depth != previous && Math.abs(frame - depth) <= 2_000_000L;
    }

    // Frame's time base is unspecified. On devices with a different epoch the
    // minimum observed offset gives a lower bound for age, plus queue delay.
    void observeClock(long frame, long now) {
        long offset = now - frame;
        if (offset >= 0 && offset < 1_000_000_000L) offsetNs = 0;
        else offsetNs = Math.min(offsetNs, offset);
    }

    long captureNs() { return captureNs; }

    static int ageMillis(long capture, long now) {
        if (now < capture || now - capture > 120_000_000L) return -1;
        return (int) ((now - capture + 999_999L) / 1_000_000L);
    }

    JSObject read(Frame frame, int width, int height) {
        long time = frame.getTimestamp();
        if (lastAttempt != 0 && time >= lastAttempt && time - lastAttempt < 85_000_000L) return null;
        lastAttempt = time;
        try (var depth = frame.acquireDepthImage16Bits()) {
            // ARCore can hand back a previous estimate when the device is busy.
            long timestamp = depth.getTimestamp();
            if (!paired(time, timestamp, lastImage) || offsetNs == Long.MAX_VALUE) return null;
            captureNs = timestamp + offsetNs;
            if (ageMillis(captureNs, System.nanoTime()) < 0) return null;
            if (grid == null) {
                var mapped = new DepthGrid(width, height);
                frame.transformCoordinates2d(Coordinates2d.VIEW_NORMALIZED, mapped.view,
                    Coordinates2d.TEXTURE_NORMALIZED, mapped.texture);
                grid = mapped;
            }
            var plane = depth.getPlanes()[0];
            grid.sample(plane.getBuffer(), depth.getWidth(), depth.getHeight(), plane.getRowStride(), plane.getPixelStride());
            lastImage = timestamp;
        } catch (NotYetAvailableException | RuntimeException unavailable) {
            // Depth is optional. Plane tracking still works in poor lighting or during warm-up.
            return null;
        }
        return new JSObject().put("w", grid.width).put("h", grid.height)
            .put("mm", Base64.encodeToString(grid.millimetres, Base64.NO_WRAP));
    }
}
