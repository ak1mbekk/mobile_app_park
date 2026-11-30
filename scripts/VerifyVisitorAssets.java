import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.zip.ZipFile;

class VerifyVisitorAssets {
    public static void main(String[] args) throws IOException {
        var web = Path.of(args[1]);
        try (var apk = new ZipFile(args[0]); var files = Files.walk(web)) {
            for (var file : files.filter(Files::isRegularFile).toList()) {
                var asset = "assets/public/" + web.relativize(file).toString().replace('\\', '/');
                var entry = apk.getEntry(asset);
                if (entry == null) {
                    throw new IOException("APK is missing " + asset);
                }
                try (var input = apk.getInputStream(entry)) {
                    if (!Arrays.equals(Files.readAllBytes(file), input.readAllBytes())) {
                        throw new IOException("APK differs at " + asset);
                    }
                }
            }
        }
        System.out.println("Visitor web assets match the APK.");
    }
}
