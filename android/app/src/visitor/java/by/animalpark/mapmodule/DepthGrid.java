package by.animalpark.mapmodule;

import java.nio.ByteBuffer;

/** A small, top-to-bottom view grid. Its UVs come from ARCore, not camera aspect guesses. */
final class DepthGrid {
    final int width, height;
    final float[] view, texture;
    final byte[] millimetres;

    DepthGrid(int viewWidth, int viewHeight) {
        float scale = Math.min(128f / Math.max(viewWidth, viewHeight), 80f / Math.min(viewWidth, viewHeight));
        width = Math.max(1, Math.round(viewWidth * scale));
        height = Math.max(1, Math.round(viewHeight * scale));
        view = new float[2 * width * height];
        texture = new float[view.length];
        millimetres = new byte[view.length];
        int i = 0;
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                view[i++] = (x + .5f) / width;
                view[i++] = (y + .5f) / height;
            }
        }
    }

    // D_16 is already little-endian camera-axis depth. Copy the two original bytes
    // including unknown (0), respecting both strides and the buffer's initial position.
    void sample(ByteBuffer source, int w, int h, int rowStride, int pixelStride) {
        int base = source.position();
        for (int i = 0; i < texture.length; i += 2) {
            float u = texture[i], v = texture[i + 1];
            int x = Math.min(w - 1, (int) (u * w));
            int y = Math.min(h - 1, (int) (v * h));
            int offset = base + y * rowStride + x * pixelStride;
            if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && offset >= base && offset < source.limit() - 1) {
                millimetres[i] = source.get(offset);
                millimetres[i + 1] = source.get(offset + 1);
            } else {
                millimetres[i] = millimetres[i + 1] = 0;
            }
        }
    }
}
