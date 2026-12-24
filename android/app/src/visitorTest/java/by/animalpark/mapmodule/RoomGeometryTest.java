package by.animalpark.mapmodule;

import static org.junit.Assert.*;

import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class RoomGeometryTest {
    private static final float[] ROTATED = {
        0,0,-1,0, 0,1,0,0, 1,0,0,0, 2,.85f,-3,1
    };

    private static FloatBuffer rectangle() {
        return FloatBuffer.wrap(new float[]{-1,-.5f, 1,-.5f, 1,.5f, -1,.5f});
    }

    @Test public void convertsPlaneLocalXZToWorldXZAndKeepsFurnitureHeight() {
        float[] floor = RoomGeometry.polygon(rectangle(), ROTATED, false);
        assertArrayEquals(new float[]{1.5f,-2, 1.5f,-4, 2.5f,-4, 2.5f,-2}, floor, 1e-6f);
        assertTrue(RoomGeometry.contains(floor, new float[]{2, .85f,-3}));
        assertTrue(RoomGeometry.contains(floor, new float[]{2.5f, .85f,-3}));
        assertFalse(RoomGeometry.contains(floor, new float[]{2.6f, .85f,-3}));
        assertArrayEquals(new float[]{.85f, 1.5f,-2, 1.5f,-4, 2.5f,-4, 2.5f,-2},
            RoomGeometry.polygon(rectangle(), ROTATED, true), 1e-6f);
    }

    @Test public void limitsVerticesWithoutExpandingTheBoundary() {
        var buffer = FloatBuffer.allocate(512);
        for (int n = 0; n < 256; n++) {
            double theta = Math.PI * n / 128;
            buffer.put((float) Math.cos(theta)).put((float) Math.sin(theta));
        }
        buffer.flip();
        float[] floor = RoomGeometry.polygon(buffer, ROTATED, false);
        assertEquals(64, floor.length);
        assertTrue(RoomGeometry.contains(floor, new float[]{2,0,-3}));
        assertFalse(RoomGeometry.contains(floor, new float[]{3.1f,0,-3}));
        assertEquals(33, RoomGeometry.polygon(buffer, ROTATED, true).length);
        assertEquals(0, buffer.position());
    }

    @Test public void excludesCeilingsFloorAndDegeneratePatches() {
        assertTrue(RoomGeometry.furniture(.18f, .3f, .2f));
        assertTrue(RoomGeometry.furniture(1.4f, .3f, 1));
        assertFalse(RoomGeometry.furniture(2.4f, 3, 5));
        assertFalse(RoomGeometry.furniture(.04f, 1, 2));
        assertFalse(RoomGeometry.furniture(.65f, .11f, 1));
        assertNull(RoomGeometry.polygon(FloatBuffer.wrap(new float[]{0,0, 0,1, 0,2}), ROTATED, false));
        assertNull(RoomGeometry.polygon(FloatBuffer.wrap(new float[]{0,0, 1,0, 1,Float.NaN}), ROTATED, true));
    }

    @Test public void retainsTheTrueWallPolygonEvenWhenItsLocalXPointsUp() {
        float[] wall = {0,1,0,0, 0,0,1,0, 1,0,0,0, 2,1,-1,1};
        var shape = RoomGeometry.wall(rectangle(), wall);
        assertArrayEquals(new float[]{1.5f,0,-1, 1.5f,2,-1, 2.5f,2,-1, 2.5f,0,-1}, shape, 1e-6f);
        assertNull(RoomGeometry.wall(rectangle(), ROTATED));
        assertTrue(RoomGeometry.nearest(List.of(new RoomGeometry.Shape(1, shape)), true, new float[]{0,2,0}, 20).isEmpty());
    }

    @Test public void doesNotInflateATriangularWallIntoARectangle() {
        float[] world = {1,0,0,0, 0,0,1,0, 0,1,0,0, 0,0,1,1};
        var triangle = FloatBuffer.wrap(new float[]{0,0, 2,0, 0,2});
        assertArrayEquals(new float[]{0,0,1, 2,0,1, 0,2,1}, RoomGeometry.wall(triangle,world),1e-6f);
    }

    @Test public void closestItemsAreSelectedByEdgeIndependentlyOfSensorOrder() {
        var items = new ArrayList<RoomGeometry.Shape>();
        for (int i = 0; i < 17; i++) {
            items.add(new RoomGeometry.Shape(i+1, new float[]{.75f, 3,1, 4,1, 4,2, 3,2}));
        }
        items.add(new RoomGeometry.Shape(18,new float[]{.75f, .35f,-.2f, 22,-.2f, 22,.2f, .35f,.2f}));
        float[] origin = new float[3];
        var first = RoomGeometry.nearest(items,false,origin,16);
        assertEquals(16,first.size());
        assertEquals(18,first.get(0).id());
        Collections.reverse(items);
        assertEquals(first,RoomGeometry.nearest(items,false,origin,16));
        var wall = new RoomGeometry.Shape(1,new float[]{-13,0,1, -13,2,1, 1,2,1, 1,0,1});
        assertEquals(1,RoomGeometry.distanceSquared(wall.polygon(),true,origin),1e-6);
    }
}
