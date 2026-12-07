import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.jar.JarFile;

class VerifyVisitorAssets {
    public static void main(String[] args) throws IOException {
        var web = Path.of(args[1]);
        boolean bundle = args[0].endsWith(".aab");
        var prefix = bundle ? "base/assets/public/" : "assets/public/";
        try (var archive = new JarFile(args[0], bundle); var files = Files.walk(web)) {
            if (bundle) {
                var entries = archive.entries();
                while (entries.hasMoreElements()) {
                    var entry = entries.nextElement();
                    if (entry.isDirectory() || entry.getName().startsWith("META-INF/")) continue;
                    try (var stream = archive.getInputStream(entry)) {
                        stream.transferTo(java.io.OutputStream.nullOutputStream());
                    }
                    if (entry.getCodeSigners() == null) {
                        throw new IOException("Unsigned bundle entry: " + entry.getName());
                    }
                }
            }
            for (var file : files.filter(Files::isRegularFile).toList()) {
                var asset = prefix + web.relativize(file).toString().replace('\\', '/');
                var entry = archive.getJarEntry(asset);
                if (entry == null) {
                    throw new IOException("Archive is missing " + asset);
                }
                try (var input = archive.getInputStream(entry)) {
                    if (!Arrays.equals(Files.readAllBytes(file), input.readAllBytes())) {
                        throw new IOException("Archive differs at " + asset);
                    }
                }
            }
        }
        System.out.println("Visitor web assets match the archive.");
    }
}
