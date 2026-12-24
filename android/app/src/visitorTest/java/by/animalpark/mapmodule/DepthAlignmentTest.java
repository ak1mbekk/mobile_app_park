package by.animalpark.mapmodule;

import static org.junit.Assert.*;
import com.google.ar.core.Pose;
import org.junit.Test;

public class DepthAlignmentTest {
    private static Pose rotated(float angle, int axis, int sign) {
        double half = Math.toRadians(angle) / 2;
        float[] q = {0,0,0,sign * (float) Math.cos(half)};
        q[axis] = sign * (float) Math.sin(half);
        return new Pose(new float[]{0,0,0}, q);
    }

    @Test public void acceptsTinyMotionAndRejectsCumulativeDrift() {
        Pose start = Pose.IDENTITY, a = Pose.makeTranslation(.03f,0,0), b = Pose.makeTranslation(.06f,0,0);
        assertTrue(FloorRenderer.aligned(start, a, 0, 0));
        assertTrue(FloorRenderer.aligned(a, b, 0, 0));
        assertFalse(FloorRenderer.aligned(start, b, 0, 0));
        assertTrue(FloorRenderer.aligned(start, Pose.makeTranslation(0,.05f,0), 0, 0));
        assertFalse(FloorRenderer.aligned(start, Pose.makeTranslation(.03f,.03f,.03f), 0, 0));
    }
    @Test public void checksYawPitchAndRollFromMeasurement() {
        for (int axis = 0; axis < 3; axis++) {
            assertTrue(FloorRenderer.aligned(Pose.IDENTITY, rotated(2.95f, axis, 1), 0, 0));
            assertFalse(FloorRenderer.aligned(Pose.IDENTITY, rotated(3.05f, axis, 1), 0, 0));
            assertFalse(FloorRenderer.aligned(rotated(75f, axis, 1), rotated(79f, axis, 1), 1, 1));
        }
    }
    @Test public void recognizesEquivalentQuaternionSignsAndRotationWrap() {
        assertTrue(FloorRenderer.aligned(rotated(50,1,1), rotated(50,1,-1), 3, 3));
        assertTrue(FloorRenderer.aligned(rotated(359,1,1), rotated(1,1,1), 0, 0));
    }
    @Test public void rejectsScreenRotationRegardlessOfPose() {
        for(int i=1;i<=3;i++) assertFalse(FloorRenderer.aligned(Pose.IDENTITY, Pose.IDENTITY, 0, i));
    }
}
