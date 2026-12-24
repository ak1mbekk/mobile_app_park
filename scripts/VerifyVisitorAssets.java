import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.jar.JarFile;

class VerifyVisitorAssets {
    // Exact bytes from the upstream v5.24.1 dist.zip. Update both digests together.
    private static void verifyMapLibre(JarFile archive, String prefix, String extension, String expected) throws IOException {
        var path = prefix + "demo/vendor/maplibre/maplibre-gl." + extension;
        var asset = archive.getJarEntry(path);
        if (asset == null) throw new IOException("Missing " + path);
        try (var input = archive.getInputStream(asset)) {
            var digest = MessageDigest.getInstance("SHA-256").digest(input.readAllBytes());
            if (!HexFormat.of().formatHex(digest).equals(expected)) throw new IOException("Unexpected MapLibre payload in " + path);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    public static void main(String[] args) throws IOException {
        var web = Path.of(args[1]);
        boolean bundle = args[0].endsWith(".aab");
        var prefix = bundle ? "base/assets/public/" : "assets/public/";
        try (var archive = new JarFile(args[0], bundle); var files = Files.walk(web)) {
            verifyMapLibre(archive, prefix, "js", "a9c9e2aa36d4d5b63b131f27c1272f1a28883eeecc0eddd1e0dbfae4033bc7c9");
            verifyMapLibre(archive, prefix, "css", "ab1e70d59ec40465bae7e7030da2f3ccf28133fd502e62bd598eefbadfd7a732");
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
