package by.animalpark.mapmodule;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.opengl.GLSurfaceView;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.coordinatorlayout.widget.CoordinatorLayout;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Config;
import com.google.ar.core.Session;
import com.google.ar.core.exceptions.CameraNotAvailableException;
import com.google.ar.core.exceptions.UnavailableException;
import com.google.ar.core.exceptions.UnsupportedConfigurationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A single local AR visit. Camera frames stay native. Send only poses, outlines and sampled depth. */
@CapacitorPlugin(name = "ParkAR")
public final class ParkARPlugin extends Plugin {
    // Creating and closing a Session can take seconds. Serialize them off the UI thread.
    private static final ExecutorService sessions = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private ActivityResultLauncher<String> permission;
    private Visit waitingForPermission;
    private Visit active;
    private String failedId;
    private boolean foreground;

    // All visit transitions run on the UI thread. Async callbacks hold the exact visit,
    // never just its JS id, so they cannot take ownership after Back or a page reload.
    private static final class Visit {
        final String id;
        final WebView web;
        PluginCall start;
        boolean checking = true;
        boolean installing;
        boolean opening;
        boolean grantedWhilePaused;
        long lastRequest;
        Session session;
        GLSurfaceView surface;
        FloorRenderer renderer;
        Drawable background;
        int color;

        Visit(String id, WebView web, PluginCall start) {
            this.id = id;
            this.web = web;
            this.start = start;
        }
    }

    @Override public void load() {
        permission = bridge.registerForActivityResult(new ActivityResultContracts.RequestPermission(), this::onPermission);
        // Bridge.Builder installs its listener list after constructing plugins.
        ui.post(() -> bridge.addWebViewListener(new WebViewListener() {
            @Override public void onPageStarted(WebView web) { cancel(); }
            @Override public boolean onRenderProcessGone(WebView web, RenderProcessGoneDetail detail) {
                cancel();
                return false;
            }
        }));
    }

    static boolean cameraPage(String url) {
        return VisitorPermissionGate.cameraPage(url) && url.endsWith("#camera");
    }

    private boolean current(Visit visit) {
        if (visit != active || visit == null) return false;
        if (!cameraPage(visit.web.getUrl()) || !visit.web.isAttachedToWindow()) {
            cancel();
            return false;
        }
        return true;
    }

    private boolean allowed() {
        return getActivity().checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod public void start(PluginCall call) {
        ui.post(() -> {
            String id = call.getString("id");
            WebView web = bridge.getWebView();
            if (id == null || id.isEmpty() || id.length() > 128 || !foreground || !cameraPage(web.getUrl())) {
                call.reject("Not on the camera screen", "STALE");
                return;
            }
            if (active != null || waitingForPermission != null) {
                call.reject("Another visit owns the camera", "STALE");
                return;
            }
            failedId = null;
            Visit visit = active = new Visit(id, web, call);
            watchPage(visit);
            if (visit != active) return;
            try {
                // The visitor explicitly entered the camera. Optional AR is
                // offered only for a supported device, never on the picker.
                ArCoreApk.getInstance().checkAvailabilityAsync(getContext(), result ->
                    ui.post(() -> availability(visit, result.isSupported())));
                ui.postDelayed(() -> availability(visit, false), 6000);
            } catch (RuntimeException | LinkageError unavailable) {
                fallback(visit);
            }
        });
    }

    // Hash-only navigation does not trigger onPageStarted. Also guard visits with stalled JS.
    private void watchPage(Visit visit) {
        if (!current(visit)) return;
        if (visit.start == null && visit.renderer.stalled()) {
            fallback(visit);
            return;
        }
        if (visit.start == null && SystemClock.elapsedRealtime() - visit.lastRequest > 15_000) {
            cancel();
            return;
        }
        ui.postDelayed(() -> watchPage(visit), 300);
    }

    private void availability(Visit visit, boolean supported) {
        if (!current(visit) || !visit.checking) return;
        visit.checking = false;
        if (!supported) { fallback(visit); return; }
        requestInstall(visit, true);
    }

    private void requestInstall(Visit visit, boolean first) {
        visit.installing = false;
        try {
            // Also mandatory with an installed APK: ARCore may still need
            // this device's profile. The optional system UI is dismissible.
            var result = ArCoreApk.getInstance().requestInstall(getActivity(), first);
            if (result == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                if (first) visit.installing = true;
                else fallback(visit);
                return;
            }
        } catch (UnavailableException | RuntimeException | LinkageError unavailable) {
            fallback(visit);
            return;
        }
        if (allowed()) { open(visit); return; }
        waitingForPermission = visit;
        try {
            permission.launch(Manifest.permission.CAMERA);
        } catch (RuntimeException error) {
            waitingForPermission = null;
            denied(visit);
        }
    }

    private void onPermission(boolean granted) {
        Visit visit = waitingForPermission;
        waitingForPermission = null;
        if (!current(visit)) return;
        if (!granted || !allowed()) { denied(visit); return; }
        if (foreground) open(visit);
        else visit.grantedWhilePaused = true;
    }

    private void open(Visit visit) {
        visit.grantedWhilePaused = false;
        visit.opening = true;
        var context = getContext().getApplicationContext();
        sessions.execute(() -> {
            Session opened = null;
            try {
                Session session = opened = new Session(context);
                boolean depth = configure(session);
                ui.post(() -> attach(visit, session, depth));
            } catch (SecurityException denied) {
                if (opened != null) closeSession(opened);
                ui.post(() -> denied(visit));
            } catch (UnavailableException | RuntimeException | LinkageError unavailable) {
                if (opened != null) closeSession(opened);
                ui.post(() -> fallback(visit));
            }
        });
        // A broken camera service must not leave the UI waiting indefinitely.
        ui.postDelayed(() -> { if (visit.start != null) fallback(visit); }, 8000);
    }

    private static void closeSession(Session session) {
        try { session.close(); } catch (RuntimeException ignored) {}
    }

    // Configuration and device capability queries need not block UI.
    // The camera is resumed only after the UI revalidates the live visit.
    private static boolean configure(Session session) {
        Config config = new Config(session)
            .setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL)
            .setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
        boolean depth = session.isDepthModeSupported(Config.DepthMode.AUTOMATIC);
        if (depth) config.setDepthMode(Config.DepthMode.AUTOMATIC);
        try {
            session.configure(config);
        } catch (UnsupportedConfigurationException unsupported) {
            if (!depth) throw unsupported;
            depth = false;
            session.configure(config.setDepthMode(Config.DepthMode.DISABLED));
        }
        return depth;
    }

    private void attach(Visit visit, Session session, boolean depth) {
        if (!current(visit)) { sessions.execute(() -> closeSession(session)); return; }
        visit.session = session;
        if (!allowed()) { denied(visit); return; }
        WebView web = visit.web;
        if (!(web.getParent() instanceof CoordinatorLayout parent) || web.getDisplay() == null) {
            fallback(visit);
            return;
        }
        try {
            session.resume();
            GLSurfaceView surface = new GLSurfaceView(getActivity());
            surface.setEGLContextClientVersion(2);
            surface.setEGLConfigChooser(8, 8, 8, 8, 16, 0);
            visit.renderer = new FloorRenderer(session, web.getDisplay(), depth, () -> ui.post(() -> ready(visit)),
                () -> ui.post(() -> fallback(visit)));
            surface.setRenderer(visit.renderer);
            surface.setRenderMode(GLSurfaceView.RENDERMODE_WHEN_DIRTY);
            visit.background = web.getBackground();
            visit.color = visit.background instanceof ColorDrawable bg ? bg.getColor() : Color.WHITE;
            visit.surface = surface;
            // Both children share the same parent and MATCH_PARENT geometry, including
            // system insets, orientation changes, split screen and display cutouts.
            var bounds = new CoordinatorLayout.LayoutParams((CoordinatorLayout.LayoutParams) web.getLayoutParams());
            parent.addView(surface, parent.indexOfChild(web), bounds);
            web.setBackgroundColor(Color.TRANSPARENT);
            surface.onResume();
            requestCameraFrame(visit);
        } catch (SecurityException denied) {
            denied(visit);
        } catch (CameraNotAvailableException | RuntimeException | LinkageError unavailable) {
            fallback(visit);
        }
    }

    // Poll close to the camera's 30 Hz cadence, not at a 120 Hz display's
    // refresh rate. LATEST_CAMERA_IMAGE keeps onPause from waiting for the
    // next sensor exposure. At most one GL render request is outstanding.
    private void requestCameraFrame(Visit visit) {
        if (active != visit) return;
        visit.surface.requestRender();
        ui.postDelayed(() -> requestCameraFrame(visit), 32);
    }

    private void ready(Visit visit) {
        if (!current(visit) || visit.start == null) return;
        visit.lastRequest = SystemClock.elapsedRealtime();
        visit.start.resolve(new JSObject().put("mode", "tracked"));
        visit.start = null;
    }

    private Visit running(PluginCall call) {
        Visit visit = active;
        if (visit == null && failedId != null && failedId.equals(call.getString("id"))) {
            call.reject("ARCore camera interrupted", "CAMERA_LOST");
            return null;
        }
        if (!current(visit) || !visit.id.equals(call.getString("id")) || visit.start != null) {
            call.reject("Session has ended", "STALE");
            return null;
        }
        visit.lastRequest = SystemClock.elapsedRealtime();
        return visit;
    }

    @PluginMethod public void frame(PluginCall call) {
        ui.post(() -> {
            Visit visit = running(call);
            if (visit != null) call.resolve(visit.renderer.frame());
        });
    }

    @PluginMethod public void reset(PluginCall call) {
        ui.post(() -> {
            Visit visit = running(call);
            if (visit != null) {
                visit.renderer.reset();
                call.resolve();
            }
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        ui.post(() -> {
            String id = call.getString("id");
            boolean closing = false;
            if (active != null && active.id.equals(id)) {
                closing = active.opening;
                cancel();
            }
            if (failedId != null && failedId.equals(id)) {
                closing = true;
                failedId = null;
            }
            if (closing) sessions.execute(() -> ui.post(call::resolve));
            else call.resolve();
        });
    }

    private void denied(Visit visit) {
        if (current(visit)) finish("DENIED");
    }

    private void fallback(Visit visit) {
        if (current(visit)) finish(null);
    }

    private void cancel() {
        if (active != null) finish("STALE");
    }

    // Stop updating GL before pausing ARCore. Return the original WebView to the
    // foreground before JS can start the regular getUserMedia camera fallback.
    private void finish(String error) {
        Visit visit = active;
        active = null;
        // Once start() resolved, the next frame tells JS whether to fall back
        // to ordinary video (camera failure) or simply stop (Back / background).
        if (visit.start == null && error == null) failedId = visit.id;
        if (visit.surface != null) {
            visit.surface.onPause();
            if (visit.surface.getParent() instanceof CoordinatorLayout parent) parent.removeView(visit.surface);
            visit.web.setBackgroundColor(visit.color);
            if (!(visit.background instanceof ColorDrawable)) visit.web.setBackground(visit.background);
        }
        if (visit.session != null) {
            try { if (visit.renderer != null) visit.renderer.detach(); } catch (RuntimeException ignored) {}
            try { visit.session.pause(); } catch (RuntimeException ignored) {}
            sessions.execute(() -> closeSession(visit.session));
        }
        if (visit.start != null) {
            PluginCall start = visit.start;
            visit.start = null;
            if (error != null) start.reject("Camera session unavailable", error);
            else {
                Runnable video = () -> start.resolve(new JSObject().put("mode", "camera"));
                if (visit.session != null) sessions.execute(() -> ui.post(video));
                else video.run();
            }
        }
    }

    @Override protected void handleOnResume() {
        foreground = true;
        Visit visit = active;
        if (!current(visit)) return;
        if (visit.installing) requestInstall(visit, false);
        else if (visit.grantedWhilePaused) open(visit);
    }

    @Override protected void handleOnPause() {
        foreground = false;
        // A system permission dialog pauses the activity before delivering its result.
        if (active != null && !active.installing && active != waitingForPermission) cancel();
    }

    @Override protected void handleOnStop() {
        // Google Play Services installation may cover or stop the Activity.
        // No camera or Session exists before the installer returns.
        if (active != null && !active.installing) cancel();
    }
    @Override protected void handleOnDestroy() { cancel(); }
}
