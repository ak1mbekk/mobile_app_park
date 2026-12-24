package by.animalpark.mapmodule;

import static org.junit.Assert.*;

import android.media.Image;
import com.google.ar.core.Frame;
import com.google.ar.core.exceptions.NotYetAvailableException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.junit.Test;

public class DepthGridTest {
    @Test public void doesNotPollTwiceForOneCameraFrameOrFailDuringWarmup() {
        class WarmingFrame extends Frame {
            long time;
            int calls;
            @Override public long getTimestamp() { return time; }
            @Override public Image acquireDepthImage16Bits() throws NotYetAvailableException {
                calls++;
                throw new NotYetAvailableException();
            }
        }
        var source = new DepthSource();
        var frame = new WarmingFrame();
        for (int i = 0; i < 60; i++) {
            frame.time = 1_000_000_000L + i * 1_000_000_000L / 60;
            assertNull(source.read(frame, 1080, 1920));
            assertNull(source.read(frame, 1080, 1920));
        }
        assertEquals(10, frame.calls);
    }

    @Test public void rejectsDelayedAndDuplicateImagesBeforeSampling() {
        assertTrue(DepthSource.paired(1_000_000_000L, 1_000_000_000L, 900_000_000L));
        assertFalse(DepthSource.paired(1_100_000_000L, 1_033_333_333L, 1_000_000_000L));
        assertFalse(DepthSource.paired(1_400_000_000L, 1_100_000_000L, 1_000_000_000L));
        assertFalse(DepthSource.paired(1_000_000_000L, 1_000_000_000L, 1_000_000_000L));
        assertFalse(DepthSource.paired(1000L,0L,123L));
    }

    @Test public void captureAgeIncludesTimeInNativeQueue() {
        assertEquals(0, DepthSource.ageMillis(200_000_000L,200_000_000L));
        assertEquals(67, DepthSource.ageMillis(200_000_000L,266_666_667L));
        assertEquals(120, DepthSource.ageMillis(200_000_000L,320_000_000L));
        assertEquals(-1, DepthSource.ageMillis(200_000_000L,320_000_001L));
        assertEquals(-1, DepthSource.ageMillis(200_000_000L,199_999_999L));
    }

    @Test public void samplesPixelCentresInTheVisibleAspectRatio() {
        var grid = new DepthGrid(1080, 1920);
        assertEquals(72, grid.width);
        assertEquals(128, grid.height);
        assertEquals(.5f / grid.width, grid.view[0], 1e-6f);
        assertEquals(.5f / grid.height, grid.view[1], 1e-6f);
        assertEquals(1f - .5f / grid.height, grid.view[grid.view.length - 1], 1e-6f);
        var landscape = new DepthGrid(1920, 1080);
        assertEquals(grid.width, landscape.height);
        assertEquals(grid.height, landscape.width);
        assertEquals(80, new DepthGrid(1600, 1600).width);
    }

    @Test public void keepsUnsignedLittleEndianDepthWithPaddingAndUnknownPixels() {
        var grid = new DepthGrid(640, 480);
        var source = ByteBuffer.allocateDirect(20).order(ByteOrder.BIG_ENDIAN);
        source.position(2);
        source.put(2, (byte) 0x34).put(3, (byte) 0x12);
        source.put(6, (byte) 0xff).put(7, (byte) 0xff);
        source.put(16, (byte) 0xab).put(17, (byte) 0xcd);
        float[] uv = {0,0, .9f,.2f, .2f,.9f, 1,1, -1,0, Float.NaN,.2f, .3f,1.1f};
        System.arraycopy(uv, 0, grid.texture, 0, uv.length);
        grid.sample(source, 2, 2, 10, 4);
        assertEquals(2, source.position());
        var values = ByteBuffer.wrap(grid.millimetres).order(ByteOrder.LITTLE_ENDIAN);
        for (int expected : new int[]{0x1234, 65535, 0, 0xcdab, 0, 0, 0}) {
            assertEquals(expected, Short.toUnsignedInt(values.getShort()));
        }
    }

    @Test public void rotatedAndCroppedTextureMapsTopLeftToTheCorrectSourceRow() {
        var grid = new DepthGrid(720, 1280);
        for (int i = 0; i < grid.view.length; i += 2) {
            grid.texture[i] = 1 - grid.view[i + 1];
            grid.texture[i + 1] = .25f + grid.view[i] * .5f;
        }
        var image = ByteBuffer.allocate(32).order(ByteOrder.LITTLE_ENDIAN);
        for (short n = 1; n <= 16; n++) image.putShort(n);
        image.flip();
        grid.sample(image, 4, 4, 8, 2);
        assertEquals(8, grid.millimetres[0]);
        assertEquals(12, grid.millimetres[2 * (grid.width - 1)]);
        assertEquals(5, grid.millimetres[2 * grid.width * (grid.height - 1)]);
        assertEquals(9, grid.millimetres[grid.millimetres.length - 2]);
    }
}
