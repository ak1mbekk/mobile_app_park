package by.animalpark.mapmodule;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewListener;
import java.net.URI;
import java.util.Map;
import java.util.function.Consumer;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_NOTIFICATIONS = 1001;
    private static final String NOTIFICATIONS_REQUESTED = "notifications_requested";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        VisitorPlugins.register(this);
        super.onCreate(savedInstanceState);
        if (BuildConfig.PARK_VISITOR_GUIDE && getBridge() != null) {
            WebView.setWebContentsDebuggingEnabled(false);
            WebView view = getBridge().getWebView();
            view.getSettings().setAllowFileAccess(false);
            view.getSettings().setAllowContentAccess(false);
            view.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
            getBridge().setWebViewClient(new VisitorWebViewClient(getBridge()));
            view.setWebChromeClient(new VisitorChromeClient(getBridge()));
            installTrailBackHandler();
        }
    }

    // Let Android handle Back normally everywhere outside the visitor AR document.
    private void installTrailBackHandler() {
        final WebView view = getBridge().getWebView();
        final String trail = getBridge().getLocalUrl() + "/demo/ar-animals.html";
        var back = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                // history.back() also visits JS-created steps that a WebView Back gesture can skip.
                String navigate = view.canGoBack() ? "history.back()" : "location.replace('index.html#park')";
                view.evaluateJavascript("(() => { const prize = document.getElementById('prize-dialog');" +
                    "const detail = document.querySelector('#fact-detail:not([hidden]) #detail-back');" +
                    "const floor = document.querySelector('#floor-controls:not([hidden]) #floor-close');" +
                    "if (floor) floor.click(); else if (prize && prize.open) prize.close(); else if (detail) detail.click(); else " +
                    navigate + "; })()", null);
            }
        };
        getOnBackPressedDispatcher().addCallback(this, back);
        getBridge().addWebViewListener(new WebViewListener() {
            private void update(String url) {
                back.setEnabled(url != null && (url.equals(trail) || url.startsWith(trail + "#") || url.startsWith(trail + "?")));
            }

            @Override public void onPageStarted(WebView webView) { update(webView.getUrl()); }
            @Override public void onPageCommitVisible(WebView webView, String url) { update(url); }
            @Override public void onPageLoaded(WebView webView) { update(webView.getUrl()); }
        });
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        if (BuildConfig.PARK_VISITOR_GUIDE || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;

        var preferences = getPreferences(MODE_PRIVATE);
        if (preferences.getBoolean(NOTIFICATIONS_REQUESTED, false)) return;
        preferences.edit().putBoolean(NOTIFICATIONS_REQUESTED, true).apply();

        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
        }
    }
}

// Only documents shipped in the visitor bundle may navigate inside its WebView.
// The ticket portal host is configured at build time and opens outside the app.
enum VisitorLink {
    INTERNAL, WEB, PHONE, EMAIL, BLOCK;

    static VisitorLink classify(String url, boolean mainFrame, boolean gesture) {
        if (!mainFrame || url == null) return BLOCK;
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException invalid) {
            return BLOCK;
        }
        if ("https".equals(uri.getScheme()) && uri.getHost() != null && uri.getRawUserInfo() == null) {
            if ("localhost".equalsIgnoreCase(uri.getHost())) {
                if (!"localhost".equals(uri.getRawAuthority()) && !"localhost:443".equals(uri.getRawAuthority())) {
                    return BLOCK;
                }
                return switch (uri.getRawPath()) {
                    case "", "/", "/index.html", "/demo/index.html", "/demo/map.html", "/demo/ar-animals.html" -> INTERNAL;
                    default -> BLOCK;
                };
            }
            return gesture && uri.getPort() != 0 && uri.getPort() <= 65535 ? WEB : BLOCK;
        }
        if (!gesture) return BLOCK;
        if (url.matches("tel:\\+?[0-9]{3,15}")) return PHONE;
        if (url.matches("mailto:[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+")) return EMAIL;
        return BLOCK;
    }

    static boolean isPrivateBridgePath(String path) {
        return path != null && (path.startsWith(Bridge.CAPACITOR_FILE_START)
            || path.startsWith(Bridge.CAPACITOR_CONTENT_START)
            || path.startsWith(Bridge.CAPACITOR_HTTP_INTERCEPTOR_START));
    }
}

final class VisitorWebViewClient extends BridgeWebViewClient {
    VisitorWebViewClient(Bridge bridge) { super(bridge); }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        VisitorLink link = VisitorLink.classify(url.toString(), request.isForMainFrame(), request.hasGesture());
        if (link == VisitorLink.INTERNAL) return false;
        if (link == VisitorLink.BLOCK || VisitorLink.classify(view.getUrl(), true, false) != VisitorLink.INTERNAL) return true;
        Intent open = switch (link) {
            case PHONE -> new Intent(Intent.ACTION_DIAL, url);
            case EMAIL -> new Intent(Intent.ACTION_SENDTO, url);
            default -> new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
        };
        try {
            view.getContext().startActivity(open);
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            Toast.makeText(view.getContext(), "Не удалось открыть ссылку", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        // Capacitor can serve device files via HTTPS independently of WebSettings.
        if (VisitorLink.isPrivateBridgePath(request.getUrl().getPath())) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
        }
        return super.shouldInterceptRequest(view, request);
    }
}

// Only the packaged visitor guide uses this client. Its local HTTPS origin
// is fixed in build-visitor.mjs, independently of the remote data API.
final class VisitorChromeClient extends BridgeWebChromeClient {
    private final WebView view;
    private final ActivityResultLauncher<String[]> permissions;
    private final VisitorPermissionGate gate = new VisitorPermissionGate();

    VisitorChromeClient(Bridge bridge) {
        super(bridge);
        view = bridge.getWebView();
        permissions = bridge.registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(),
            result -> gate.finish(view.getUrl(), result));
        bridge.addWebViewListener(new WebViewListener() {
            @Override public void onPageStarted(WebView webView) { gate.leaveDocument(); }
        });
    }

    @Override public void onPermissionRequest(PermissionRequest request) {
        if (!gate.requestCamera(request, String.valueOf(request.getOrigin()), view.getUrl(), request.getResources(), allow -> {
            if (allow) request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
            else request.deny();
        })) return;
        permissions.launch(new String[] { Manifest.permission.CAMERA });
    }

    @Override public void onPermissionRequestCanceled(PermissionRequest request) {
        gate.cancelCamera(request);
    }

    // The guest guide has no upload fields. Do not start a picker or a separate
    // camera activity through the inherited file chooser.
    @Override public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
            FileChooserParams params) {
        callback.onReceiveValue(null);
        return true;
    }

    @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
        if (!gate.requestLocation(origin, view.getUrl(), allow -> callback.invoke(origin, allow, false))) return;
        permissions.launch(new String[] {
            Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION
        });
    }

    @Override public void onGeolocationPermissionsHidePrompt() { gate.cancelLocation(); }
}

final class VisitorPermissionGate {
    // Keep an outstanding Android result reserved even after WebView cancels
    // its request. It must never answer a request from a different document.
    private boolean waiting;
    private Object camera;
    private Consumer<Boolean> pending;

    private static boolean localOrigin(String origin) {
        return "https://localhost".equals(origin) || "https://localhost/".equals(origin)
            || "https://localhost:443".equals(origin) || "https://localhost:443/".equals(origin);
    }

    static URI localPage(String url, String path) {
        if (url == null) return null;
        try {
            URI uri = URI.create(url);
            return localOrigin(uri.getScheme() + "://" + uri.getRawAuthority()) && path.equals(uri.getRawPath()) ? uri : null;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    static boolean cameraPage(String url) {
        URI uri = localPage(url, "/demo/ar-animals.html");
        if (uri == null) return false;
        String fragment = uri.getRawFragment();
        boolean animal = false;
        if (uri.getRawQuery() != null) {
            for (String part : uri.getRawQuery().split("&")) {
                // Bundled links have literal keys. URLSearchParams decodes keys,
                // so an escaped or duplicate key must not hide a different animal.
                String[] pair = part.split("=", 2);
                if (pair[0].contains("%")) return false;
                if (!pair[0].equals("animal")) continue;
                if (animal || pair.length != 2) return false;
                if (!pair[1].equals("raccoon") && !pair[1].equals("caracal") && !pair[1].equals("capybara")) return false;
                animal = true;
            }
        }
        return "camera".equals(fragment) || (animal && (fragment == null || fragment.isEmpty() || "ar".equals(fragment)));
    }

    boolean requestCamera(Object request, String origin, String page, String[] resources, Consumer<Boolean> reply) {
        if (waiting || !localOrigin(origin) || !cameraPage(page)
            || resources.length != 1 || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
            reply.accept(false);
            return false;
        }
        camera = request;
        pending = reply;
        waiting = true;
        return true;
    }

    boolean requestLocation(String origin, String page, Consumer<Boolean> reply) {
        if (waiting || !localOrigin(origin) || localPage(page, "/demo/map.html") == null) {
            reply.accept(false);
            return false;
        }
        pending = reply;
        waiting = true;
        return true;
    }

    void cancelCamera(Object request) {
        if (camera == request) {
            camera = null;
            pending = null;
        }
    }
    void cancelLocation() { if (camera == null) pending = null; }
    void leaveDocument() { resolve(null, false, false); }

    void finish(String page, Map<String, Boolean> result) {
        waiting = false;
        resolve(page, Boolean.TRUE.equals(result.get(Manifest.permission.CAMERA)),
            Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_COARSE_LOCATION))
                || Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_FINE_LOCATION)));
    }

    private void resolve(String page, boolean allowCamera, boolean allowLocation) {
        if (pending == null) return;
        var reply = pending;
        boolean capture = camera != null;
        camera = null;
        pending = null;
        reply.accept(capture ? allowCamera && cameraPage(page)
            : allowLocation && localPage(page, "/demo/map.html") != null);
    }
}
