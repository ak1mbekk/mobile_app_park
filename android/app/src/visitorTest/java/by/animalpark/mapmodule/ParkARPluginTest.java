package by.animalpark.mapmodule;

import static org.junit.Assert.*;

import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.Test;

public class ParkARPluginTest {
    private static final String TRAIL = "https://localhost/demo/ar-animals.html";
    private static final float[] EYE = {0, 1.5f, 0};
    private static final float[] FLOOR = {0, 0, -2};
    private final StableFloorHit candidate = new StableFloorHit();

    @Test public void exportsOnlyTheFourEncounterMethods() {
        assertEquals("ParkAR", ParkARPlugin.class.getAnnotation(CapacitorPlugin.class).name());
        var methods = Arrays.stream(ParkARPlugin.class.getDeclaredMethods())
            .filter(method -> method.isAnnotationPresent(PluginMethod.class))
            .map(method -> method.getName()).collect(Collectors.toSet());
        assertEquals(Set.of("start", "frame", "stop", "reset"), methods);
    }

    @Test public void acceptsOnlyTheCameraDocumentWithAValidAnimalQuery() {
        for (String name : List.of("raccoon", "caracal", "capybara")) {
            assertTrue(ParkARPlugin.cameraPage(TRAIL + "?animal=" + name + "#camera"));
        }
        assertTrue(ParkARPlugin.cameraPage(TRAIL + "#camera"));
        assertFalse(ParkARPlugin.cameraPage(null));
        for (String page : List.of(TRAIL, TRAIL + "?animal=capybara", TRAIL + "?animal=caracal#ar",
                TRAIL + "#facts", TRAIL + "#result", TRAIL + "#camera#camera",
                TRAIL + "?animal=unknown#camera", TRAIL + "?animal=raccoon&animal=caracal#camera",
                TRAIL + "?%61nimal=raccoon#camera", "https://localhost/demo/index.html#camera",
                "https://other.invalid/demo/ar-animals.html#camera", "http://localhost/demo/ar-animals.html#camera")) {
            assertFalse(page, ParkARPlugin.cameraPage(page));
        }
    }

    @Test public void distanceIsHorizontalAndHeightIsRelativeToCamera() {
        assertTrue(StableFloorHit.inReach(EYE, new float[]{0, .7f, -.9f}));
        assertTrue(StableFloorHit.inReach(new float[]{0,.75f,0}, FLOOR));
        assertFalse(StableFloorHit.inReach(new float[]{0,.42f,0}, FLOOR));
        assertTrue(StableFloorHit.inReach(EYE, new float[]{3.6f, -1, 0}));
        assertTrue(StableFloorHit.inReach(new float[]{-3, .3f, 2}, new float[]{-2, -.8f, 4}));
        assertFalse(StableFloorHit.inReach(EYE, new float[]{0, 0, -.89f}));
        assertFalse(StableFloorHit.inReach(EYE, new float[]{3, 0, 2}));
        assertFalse(StableFloorHit.inReach(EYE, new float[]{0, 1.01f, -2}));
        assertFalse(StableFloorHit.inReach(EYE, new float[]{0, Float.NaN, -2}));
        assertFalse(StableFloorHit.inReach(EYE, new float[]{Float.POSITIVE_INFINITY, 0, -2}));
    }

    private static final float[] ROOM = {-2,-4, 2,-4, 2,0, -2,0};

    @Test public void rejectsNarrowAndSmallPatchesWithoutDependingOnOrientation() {
        var map = new RoomMap();
        assertFalse(map.accepts(EYE, FLOOR, 2, 2));
        map.addSupport(0, ROOM);
        assertTrue(map.accepts(EYE, FLOOR, .8f, 1.2f));
        assertTrue(map.accepts(EYE, FLOOR, 1.2f, .8f));
        assertFalse(map.accepts(EYE, FLOOR, .79f, 3f));
        assertFalse(map.accepts(EYE, FLOOR, 1.19f, 1f));
        assertFalse(map.accepts(EYE, FLOOR, Float.POSITIVE_INFINITY, 2));
        assertFalse(map.accepts(EYE, FLOOR, 1.2f, Float.NaN));
        assertFalse(map.accepts(EYE, new float[]{0, .75f, -2}, 1, 2));
    }

    @Test public void tableOnlyRequiresConfirmationAndAnOverlappingFloorRejectsIt() {
        var map = new RoomMap();
        float[] table = {0, .74f, -1.7f};
        float[] viewer = {0,1.56f,0};
        map.addSupport(.74f, new float[]{-.8f,-2.15f, .8f,-2.15f, .8f,-1.25f, -.8f,-1.25f});
        assertTrue(map.accepts(viewer, table, 1.6f, .9f));
        // A 12 m floor with centre over 5 m away still supports this point.
        map.addSupport(0, new float[]{-6,-11.1f, 6,-11.1f, 6,.9f, -6,.9f});
        assertTrue(map.raised(table));
        assertFalse(map.accepts(viewer, table, 1.6f, .9f));
        assertTrue(map.accepts(viewer, FLOOR, 2, 1));
    }

    @Test public void ignoresAdjacentLowerFloorsStepsAndBasement() {
        var map = new RoomMap();
        map.addSupport(0, ROOM);
        map.addSupport(-.17f, ROOM);
        map.addSupport(-.85f, new float[]{3,-1, 5,-1, 5,1, 3,1});
        map.addSupport(-2, ROOM);
        assertFalse(map.raised(FLOOR));
        assertTrue(map.accepts(EYE, FLOOR, 2, 1));
    }

    @Test public void retainsPlaneIdsAcrossBriefInterruptionsAndLimitsScans() {
        var map = new RoomMap();
        int a = map.idFor("armchair"), b = map.idFor("desk");
        assertTrue(a > 0 && b > 0 && a != b);
        map.scan(List.of(), 1_000_000_000L, true);
        assertEquals(a, map.idFor(new String("armchair")));
        assertFalse(map.due(1_249_999_999L, false));
        assertTrue(map.due(1_250_000_000L, false));
        assertFalse(map.due(1_349_999_999L, true));
        assertTrue(map.due(1_350_000_000L, true));
        for (int i=0;i<13;i++) map.scan(List.of(), 2_000_000_000L, true);
        assertNotEquals(a, map.idFor("armchair"));
        map.reset();
        assertTrue(map.due(1_000_000_001L, true));
        assertNotEquals(b, map.idFor("desk"));
    }

    private boolean sample(int plane, float[] hit, int milliseconds) {
        return candidate.stable(plane, hit, milliseconds * 1_000_000L);
    }

    @Test public void requiresFourTenthsOfContinuousObservation() {
        assertFalse(sample(1, FLOOR, 0));
        assertFalse(sample(1, FLOOR, 140));
        assertFalse(sample(1, FLOOR, 280));
        assertFalse(sample(1, FLOOR, 399));
        assertTrue(sample(1, new float[]{.08f, .02f, -2}, 400));
        candidate.clear();
        assertFalse(sample(1, FLOOR, 410));
    }

    @Test public void rejectsPlaneChangesJitterLostTrackingAndCumulativeDrift() {
        for (int reason = 0; reason < 6; reason++) {
            candidate.clear();
            assertFalse(sample(1, FLOOR, 0));
            assertFalse(sample(1, FLOOR, 150));
            assertFalse(sample(1, new float[]{.08f, 0, -2}, 295));
            if (reason == 0) assertFalse(sample(2, FLOOR, 405));
            if (reason == 1) assertFalse(sample(1, new float[]{.16f, 0, -2}, 405));
            if (reason == 2) assertFalse(sample(1, new float[]{0, .04f, -2}, 405));
            if (reason == 3) assertFalse(sample(1, FLOOR, 505));
            if (reason == 4) assertFalse(sample(1, FLOOR, 280));
            if (reason == 5) candidate.clear();
            assertFalse(sample(1, FLOOR, 420));
        }
    }
}
