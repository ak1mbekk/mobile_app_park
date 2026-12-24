package by.animalpark.mapmodule;

import static android.Manifest.permission.ACCESS_COARSE_LOCATION;
import static android.Manifest.permission.ACCESS_FINE_LOCATION;
import static android.Manifest.permission.CAMERA;
import static android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE;
import static android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE;
import static org.junit.Assert.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class VisitorPermissionGateTest {
    private static final String LOCAL = "https://localhost";
    private static final String TRAIL = LOCAL + "/demo/ar-animals.html";
    private static final String CAMERA_PAGE = TRAIL + "?animal=caracal#camera";
    private static final String MAP = LOCAL + "/demo/map.html?view=3d#map/1";
    private static final String[] VIDEO = { RESOURCE_VIDEO_CAPTURE };
    private final VisitorPermissionGate gate = new VisitorPermissionGate();
    private final Object request = new Object();
    private final List<Boolean> replies = new ArrayList<>();

    @Test public void acceptsOnlyTheCameraView() {
        for (String page : List.of(CAMERA_PAGE, TRAIL + "#camera", TRAIL + "?animal=raccoon",
                TRAIL + "?animal=capybara#camera", TRAIL + "?animal=capybara",
                TRAIL + "?guide-entry=direct&animal=raccoon#camera", "https://localhost:443/demo/ar-animals.html#camera")) {
            assertTrue(page, gate.requestCamera(request, LOCAL + "/", page, VIDEO, replies::add));
            gate.finish(page, Map.of(CAMERA, true));
            assertEquals(List.of(true), replies);
            replies.clear();
        }
        for (String page : List.of(TRAIL, MAP, TRAIL + "#ar", TRAIL + "?animal=unknown#camera",
                TRAIL + "?animal=capybara#facts", TRAIL + "?animal=capybara#quiz", TRAIL + "?animal=capybara#result",
                TRAIL + "?animal=raccoon#facts", TRAIL + "#quiz", TRAIL + "#result",
                "https://example.org/demo/ar-animals.html#camera", "https://localhost:81/demo/ar-animals.html#camera")) {
            assertFalse(page, gate.requestCamera(request, LOCAL, page, VIDEO, replies::add));
            assertEquals(List.of(false), replies);
            replies.clear();
        }
    }

    @Test public void deniesForeignOriginsAndUnexpectedResources() {
        for (String origin : List.of("http://localhost", "https://example.org", "https://localhost:444", "null")) {
            assertFalse(gate.requestCamera(request, origin, CAMERA_PAGE, VIDEO, replies::add));
            assertFalse(gate.requestLocation(origin, MAP, replies::add));
        }
        assertFalse(gate.requestCamera(request, LOCAL, CAMERA_PAGE,
            new String[]{ RESOURCE_AUDIO_CAPTURE, RESOURCE_VIDEO_CAPTURE }, replies::add));
        assertFalse(gate.requestCamera(request, LOCAL, CAMERA_PAGE, new String[]{ "unknown" }, replies::add));
        assertFalse(gate.requestLocation(LOCAL, TRAIL, replies::add));
        assertEquals(11, replies.size());
        assertFalse(replies.contains(true));
    }

    @Test public void doesNotTreatAmbiguousAnimalSelectionAsTheLegacyCameraLink() {
        for (String query : List.of("animal", "animal=", "%61nimal=capybara", "animal=caracal&animal=raccoon",
                "animal=capybara&animal=caracal", "animal=raccoon&animal=capybara", "animal=capybara&animal=capybara")) {
            assertFalse(query, VisitorPermissionGate.cameraPage(TRAIL + "?" + query + "#camera"));
        }
        assertTrue(VisitorPermissionGate.cameraPage(TRAIL + "?animal=caracal#camera"));
        assertTrue(VisitorPermissionGate.cameraPage(TRAIL + "#camera"));
    }

    @Test public void openingThePoolWhileWaitingForPermissionCancelsCameraAccess() {
        assertTrue(gate.requestCamera(request, LOCAL, TRAIL + "?animal=capybara#camera", VIDEO, replies::add));
        gate.finish(TRAIL + "?animal=capybara#facts", Map.of(CAMERA, true));
        assertEquals(List.of(false), replies);
    }

    @Test public void mapAcceptsEitherAccuracyAndHonorsAndroidDenial() {
        for (String permission : List.of(ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION)) {
            assertTrue(gate.requestLocation(LOCAL + ":443", MAP, replies::add));
            gate.finish(MAP, Map.of(permission, true));
        }
        assertTrue(gate.requestLocation(LOCAL, MAP, replies::add));
        gate.finish(MAP, Map.of(ACCESS_COARSE_LOCATION, false, ACCESS_FINE_LOCATION, false));
        assertEquals(List.of(true, true, false), replies);
    }

    @Test public void deniesEmptyResultsAndRechecksTheCurrentTab() {
        assertTrue(gate.requestCamera(request, LOCAL, CAMERA_PAGE, VIDEO, replies::add));
        gate.finish(CAMERA_PAGE, Map.of());
        assertTrue(gate.requestCamera(request, LOCAL, CAMERA_PAGE, VIDEO, replies::add));
        gate.finish(TRAIL + "?animal=caracal#facts", Map.of(CAMERA, true));
        assertTrue(gate.requestLocation(LOCAL, MAP, replies::add));
        gate.finish(CAMERA_PAGE, Map.of(ACCESS_COARSE_LOCATION, true));
        assertEquals(List.of(false, false, false), replies);
    }

    @Test public void navigatingAwayDiscardsTheOldResultEvenIfTheUserComesBack() {
        assertTrue(gate.requestCamera(request, LOCAL, CAMERA_PAGE, VIDEO, replies::add));
        gate.leaveDocument();
        assertFalse(gate.requestLocation(LOCAL, MAP, replies::add));
        gate.finish(CAMERA_PAGE, Map.of(CAMERA, true));
        assertEquals(List.of(false, false), replies);
        assertTrue(gate.requestLocation(LOCAL, MAP, replies::add));
        gate.leaveDocument();
        gate.finish(MAP, Map.of(ACCESS_FINE_LOCATION, true));
        assertEquals(List.of(false, false, false), replies);
    }

    @Test public void canceledWebViewRequestsDoNotReceiveAnotherCallback() {
        assertTrue(gate.requestCamera(request, LOCAL, CAMERA_PAGE, VIDEO, replies::add));
        gate.cancelCamera(request);
        gate.finish(CAMERA_PAGE, Map.of(CAMERA, true));
        assertTrue(gate.requestLocation(LOCAL, MAP, replies::add));
        gate.cancelLocation();
        gate.finish(MAP, Map.of(ACCESS_COARSE_LOCATION, true));
        assertTrue(replies.isEmpty());
    }
}
