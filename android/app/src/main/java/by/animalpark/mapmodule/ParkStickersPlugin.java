package by.animalpark.mapmodule;

import android.content.ContentResolver;
import android.net.Uri;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;

/** Export a bundled reward to the destination chosen in the Android file picker. */
@CapacitorPlugin(name = "ParkStickers")
public final class ParkStickersPlugin extends Plugin {
    private ActivityResultLauncher<String> picker;
    private PluginCall pending;

    @Override public void load() {
        picker = bridge.registerForActivityResult(
            new ActivityResultContracts.CreateDocument("image/webp"), this::onDestination);
    }

    // Only the sticker grid, never arbitrary WebView paths, URLs or file contents.
    static boolean isSticker(String filename) {
        if (filename == null) return false;
        return switch (filename) {
            case "raccoon-hello.webp", "raccoon-love.webp", "raccoon-sleep.webp", "raccoon-walk.webp",
                 "raccoon-laugh.webp", "raccoon-what.webp", "raccoon-not-me.webp",
                 "raccoon-morning.webp", "raccoon-running.webp", "raccoon-where.webp",
                 "caracal-hello.webp", "caracal-love.webp", "caracal-sleep.webp", "caracal-walk.webp",
                 "caracal-slyshal.webp", "caracal-osuzhdayu.webp", "caracal-denyak-net.webp",
                 "caracal-ya-vsyo.webp", "caracal-shlyopnu.webp", "caracal-pon.webp",
                 "capybara-hello.webp", "capybara-love.webp", "capybara-sleep.webp", "capybara-walk.webp",
                 "capybara-mne-po-kayfu.webp", "capybara-kapibardak.webp", "capybara-uzhe-lechu.webp",
                 "capybara-ya-v-resurse.webp", "capybara-popodrobnee.webp", "capybara-reshaem-vopros.webp" -> true;
            default -> false;
        };
    }

    @PluginMethod public void save(PluginCall call) {
        String filename = call.getString("filename");
        if (!isSticker(filename)) {
            call.reject("Unknown sticker");
            return;
        }
        bridge.executeOnMainThread(() -> {
            String page = bridge.getWebView().getUrl();
            if (pending != null || VisitorPermissionGate.localPage(page, "/demo/ar-animals.html") == null) {
                call.reject("Sticker export unavailable");
                return;
            }
            pending = call;
            try {
                picker.launch(filename);
            } catch (RuntimeException unavailable) {
                pending = null;
                call.reject("Cannot open the document picker", unavailable);
            }
        });
    }

    private void onDestination(Uri destination) {
        PluginCall call = pending;
        pending = null;
        if (call == null) return;
        if (destination == null) {
            call.resolve(new JSObject().put("status", "cancelled"));
            return;
        }
        if (!ContentResolver.SCHEME_CONTENT.equals(destination.getScheme())) {
            call.reject("Invalid document destination");
            return;
        }
        // Document providers may block. Do not report success until close() succeeds.
        execute(() -> {
            String asset = "public/demo/assets/ar/" + call.getString("filename");
            try (var input = getContext().getAssets().open(asset);
                 var output = getContext().getContentResolver().openOutputStream(destination)) {
                if (output == null) throw new IOException("No output stream");
                byte[] buffer = new byte[16384];
                for (int count; (count = input.read(buffer)) != -1;) output.write(buffer, 0, count);
            } catch (IOException | RuntimeException error) {
                call.reject("Could not save sticker", error);
                return;
            }
            call.resolve(new JSObject().put("status", "saved"));
        });
    }
}
