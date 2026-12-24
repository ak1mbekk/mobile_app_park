package by.animalpark.mapmodule;

import static android.opengl.GLES11Ext.GL_TEXTURE_EXTERNAL_OES;
import static android.opengl.GLES20.*;

import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;

/** A full-surface camera pass. ARCore maps NDC to the cropped, rotated camera texture. */
final class CameraBackground {
    private final FloatBuffer quad = buffer().put(new float[] {-1,-1, 1,-1, -1,1, 1,1});
    private final FloatBuffer uv = buffer();
    private boolean mapped;
    private final int program;
    private final int position;
    private final int texCoord;
    final int texture;

    CameraBackground() {
        int[] names = new int[1];
        glGenTextures(1, names, 0);
        texture = names[0];
        glBindTexture(GL_TEXTURE_EXTERNAL_OES, texture);
        glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_EXTERNAL_OES, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);

        int vertex = shader(GL_VERTEX_SHADER,
            "attribute vec2 aPoint; attribute vec2 aUV; varying mediump vec2 uv;" +
            "void main(){ gl_Position=vec4(aPoint,0.,1.); uv=aUV; }");
        int fragment = shader(GL_FRAGMENT_SHADER,
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision mediump float; uniform samplerExternalOES feed; varying mediump vec2 uv;" +
            "void main(){ gl_FragColor=vec4(texture2D(feed,uv).rgb,1.); }");
        program = glCreateProgram();
        glAttachShader(program, vertex);
        glAttachShader(program, fragment);
        glLinkProgram(program);
        glDeleteShader(vertex);
        glDeleteShader(fragment);
        int[] linked = new int[1];
        glGetProgramiv(program, GL_LINK_STATUS, linked, 0);
        if (linked[0] == 0) throw new IllegalStateException(glGetProgramInfoLog(program));
        position = glGetAttribLocation(program, "aPoint");
        texCoord = glGetAttribLocation(program, "aUV");
        glUseProgram(program);
        glUniform1i(glGetUniformLocation(program, "feed"), 0);
    }

    void draw(Frame frame, boolean changed) {
        if (!mapped || changed) {
            quad.position(0);
            uv.position(0);
            frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, quad,
                Coordinates2d.TEXTURE_NORMALIZED, uv);
            mapped = true;
        }
        quad.position(0);
        uv.position(0);
        glUseProgram(program);
        glActiveTexture(GL_TEXTURE0);
        glBindTexture(GL_TEXTURE_EXTERNAL_OES, texture);
        glVertexAttribPointer(position, 2, GL_FLOAT, false, 0, quad);
        glVertexAttribPointer(texCoord, 2, GL_FLOAT, false, 0, uv);
        glEnableVertexAttribArray(position);
        glEnableVertexAttribArray(texCoord);
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        if (glGetError() != GL_NO_ERROR) throw new IllegalStateException("Camera rendering failed");
    }

    private static FloatBuffer buffer() {
        return ByteBuffer.allocateDirect(8 * Float.BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer();
    }

    private static int shader(int type, String source) {
        int shader = glCreateShader(type);
        glShaderSource(shader, source);
        glCompileShader(shader);
        int[] compiled = new int[1];
        glGetShaderiv(shader, GL_COMPILE_STATUS, compiled, 0);
        if (compiled[0] == 0) throw new IllegalStateException(glGetShaderInfoLog(shader));
        return shader;
    }
}
