package by.animalpark.mapmodule;

import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.os.SystemClock;
import android.view.Display;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.ar.core.Anchor;
import com.google.ar.core.Camera;
import com.google.ar.core.Frame;
import com.google.ar.core.Plane;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;
import com.google.ar.core.exceptions.CameraNotAvailableException;
import com.google.ar.core.exceptions.DeadlineExceededException;
import com.google.ar.core.exceptions.NotTrackingException;
import com.google.ar.core.exceptions.ResourceExhaustedException;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/** Camera texture, hit tests and poses all come from a single ARCore frame. */
final class FloorRenderer implements GLSurfaceView.Renderer {
    private final Session session;
    private final Display display;
    private final Runnable ready;
    private final Runnable failure;
    private final DepthSource depthSource;
    private final StableFloorHit candidate = new StableFloorHit();
    private final RoomMap mapped = new RoomMap();
    private final float[] projection = new float[16];
    private final float[] view = new float[16];
    private CameraBackground background;
    private int width, height, rotation = -1;
    private boolean started, failed;
    private long previousTimestamp;
    private volatile long lastImage;
    private boolean publishedAnchor, pendingSearch;
    private Anchor anchor;

    // UI thread requests a reset. Never expose a previous anchor while it is being detached.
    private volatile int requestedReset;
    private volatile int appliedReset;
    private static final String[] POSE_KEYS = {"tracking", "projection", "view", "eye", "anchor", "needsConfirmation"};
    private JSObject latest = lost(), pendingRoom, pendingDepth;
    private long depthAt;
    private int depthRotation;
    private Pose depthPose;
    private static final float MIN_ROTATION_DOT = (float) Math.cos(Math.toRadians(3.0) / 2);

    FloorRenderer(Session session, Display display, boolean depth, Runnable ready, Runnable failure) {
        this.session = session;
        this.display = display;
        this.depthSource = depth ? new DepthSource() : null;
        this.ready = ready;
        this.failure = failure;
    }

    private static JSObject lost() { return new JSObject().put("tracking", false); }

    static boolean aligned(Pose capture, Pose current, int captureRotation, int currentRotation) {
        if (captureRotation != currentRotation) return false;
        float dx = current.tx() - capture.tx(), dy = current.ty() - capture.ty(), dz = current.tz() - capture.tz();
        // Unit quaternions q and -q represent the same orientation. Compare against
        // the original capture, not the previous frame, to catch cumulative movement.
        float dot = capture.qx() * current.qx() + capture.qy() * current.qy()
            + capture.qz() * current.qz() + capture.qw() * current.qw();
        return dx * dx + dy * dy + dz * dz <= .05f * .05f && Math.abs(dot) >= MIN_ROTATION_DOT;
    }

    // JS and the GL surface have different frame rates. Keep at most one unread
    // room/depth update and never mutate or resend a previously delivered packet.
    synchronized JSObject frame() {
        if (appliedReset != requestedReset) return lost();
        // A slow WebView must observe removal even if a new dwell completed
        // before it polled. Otherwise a replacement inherits confirmation.
        if (pendingSearch) {
            pendingSearch = false;
            return new JSObject().put("tracking", true);
        }
        if (lastImage == 0 || SystemClock.elapsedRealtime() - lastImage > 300) return lost();
        if (pendingDepth != null) {
            int age = DepthSource.ageMillis(depthAt, System.nanoTime());
            if (age < 0 || depthRotation != display.getRotation()) pendingDepth = null;
            else pendingDepth.put("ageMs", age);
        }
        if (pendingRoom == null && pendingDepth == null) return latest;
        JSObject packet = new JSObject();
        for (String key : POSE_KEYS) packet.put(key, latest.opt(key));
        if (pendingRoom != null) packet.put("room", pendingRoom);
        if (pendingDepth != null) packet.put("depth", pendingDepth);
        pendingRoom = pendingDepth = null;
        return packet;
    }

    private synchronized void publish(JSObject pose, JSObject room, JSObject depth, Pose cameraPose) {
        latest = pose;
        if (!pose.has("anchor")) {
            pendingRoom = pendingDepth = null;
            if (!pose.optBoolean("tracking") || anchor != null) mapped.invalidate();
            return;
        }
        publishedAnchor = true;
        if (room != null) pendingRoom = room;
        if (depth != null) {
            pendingDepth = depth;
            depthAt = depthSource.captureNs();
            depthPose = cameraPose;
            depthRotation = rotation;
        } else if (pendingDepth != null && !aligned(depthPose, cameraPose, depthRotation, rotation)) {
            pendingDepth = null;
        }
    }

    void reset() { requestedReset++; }

    boolean stalled() {
        return lastImage != 0 && SystemClock.elapsedRealtime() - lastImage > 5000;
    }

    // Only on the GL thread, or after the surface has stopped.
    synchronized void detach() {
        candidate.clear();
        mapped.reset();
        pendingSearch |= publishedAnchor;
        latest = lost();
        publishedAnchor = false;
        pendingDepth = pendingRoom = null;
        if (anchor != null) {
            anchor.detach();
            anchor = null;
        }
    }

    private void fail() {
        if (failed) return;
        failed = true;
        publish(lost(), null, null, null);
        failure.run();
    }

    @Override public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        try {
            background = new CameraBackground();
            session.setCameraTextureName(background.texture);
            rotation = -1;
        } catch (RuntimeException | LinkageError error) { fail(); }
    }

    @Override public void onSurfaceChanged(GL10 gl, int w, int h) {
        synchronized (this) { pendingDepth = null; }
        width = w;
        height = h;
        rotation = -1;
        GLES20.glViewport(0, 0, w, h);
    }

    @Override public void onDrawFrame(GL10 gl) {
        if (failed || width <= 0 || height <= 0) return;
        try {
            int reset = requestedReset;
            if (reset != appliedReset) {
                detach();
                publish(lost(), null, null, null);
                appliedReset = reset;
            }
            int nextRotation = display.getRotation();
            boolean changed = nextRotation != rotation;
            if (changed) {
                rotation = nextRotation;
                session.setDisplayGeometry(rotation, width, height);
                candidate.clear();
            }
            Frame frame = session.update();
            if (depthSource != null && (changed || frame.hasDisplayGeometryChanged())) {
                depthSource.invalidateGeometry();
                synchronized (this) { pendingDepth = null; }
            }
            if (frame.getTimestamp() == 0) return;
            long now = SystemClock.elapsedRealtime();
            boolean fresh = previousTimestamp != frame.getTimestamp();
            if (fresh) {
                previousTimestamp = frame.getTimestamp();
                lastImage = now;
            }
            if (now - lastImage > 5000) { fail(); return; }
            if (depthSource != null && fresh) depthSource.observeClock(frame.getTimestamp(), System.nanoTime());
            background.draw(frame, changed || frame.hasDisplayGeometryChanged());
            if (now - lastImage > 300) publish(lost(), null, null, null);
            else if (fresh || changed || frame.hasDisplayGeometryChanged()) pose(frame);
            if (!started) {
                started = true;
                ready.run();
            }
        } catch (CameraNotAvailableException | RuntimeException | LinkageError error) { fail(); }
    }

    private void pose(Frame frame) {
        Camera camera = frame.getCamera();
        if (camera.getTrackingState() != TrackingState.TRACKING) {
            candidate.clear();
            publish(lost(), null, null, null);
            return;
        }
        Pose cameraPose = camera.getDisplayOrientedPose();
        float[] eye = cameraPose.getTranslation();
        if (anchor != null && anchor.getTrackingState() == TrackingState.STOPPED) detach();
        long time = frame.getTimestamp();
        boolean mapRoom = mapped.due(time, anchor != null);
        if (mapRoom) mapped.scan(session.getAllTrackables(Plane.class), time, anchor != null);
        if (anchor == null) {
            acquire(frame, eye);
            if (anchor != null) {
                // Acquisition scans only support. Include all obstacles in
                // the first frame eligible for confirmation.
                mapped.scan(session.getAllTrackables(Plane.class), time, true);
                mapRoom = true;
            }
        }
        if (anchor != null && anchor.getTrackingState() != TrackingState.TRACKING) {
            publish(lost(), null, null, null);
            return;
        }

        camera.getProjectionMatrix(projection, 0, .03f, 50f);
        camera.getViewMatrix(view, 0);
        // JSONArray copies the floats. The published object is immutable from here on.
        JSObject result = new JSObject().put("tracking", true)
            .put("projection", JSArray.from(projection)).put("view", JSArray.from(view)).put("eye", JSArray.from(eye));
        JSObject room = null, depth = null;
        if (anchor != null) {
            var origin = anchor.getPose();
            float[] position = origin.getTranslation();
            // A newly mapped lower floor revealed a tabletop. Remove the mistaken
            // anchor and require a fresh dwell rather than jumping to the lower plane.
            if (mapped.raised(position)) detach();
            else {
                result.put("anchor", JSArray.from(position)).put("needsConfirmation", true);
                if (mapRoom) room = mapped.describe(position);
                if (depthSource != null) depth = depthSource.read(frame, width, height);
            }
        }
        publish(result, room, depth, cameraPose);
    }

    private void acquire(Frame frame, float[] eye) {
        try {
            for (var hit : frame.hitTest(width * .5f, height * .5f)) {
                if (!(hit.getTrackable() instanceof Plane plane)
                        || plane.getTrackingState() != TrackingState.TRACKING || plane.getSubsumedBy() != null) continue;
                var pose = hit.getHitPose();
                if (!plane.isPoseInPolygon(pose)) continue;
                if (plane.getType() != Plane.Type.HORIZONTAL_UPWARD_FACING) break;
                float[] point = pose.getTranslation();
                // ARCore sorts by distance. The first real horizontal polygon blocks
                // the ray even when too small, too high or otherwise unsuitable.
                if (!mapped.accepts(eye, point, plane.getExtentX(), plane.getExtentZ())) break;
                if (!candidate.stable(plane, point, frame.getTimestamp())) return;
                anchor = hit.createAnchor();
                break;
            }
        } catch (NotTrackingException | DeadlineExceededException | ResourceExhaustedException transientLoss) {
            // The plane may have changed between the hit test and the anchor request.
        }
        candidate.clear();
    }
}
