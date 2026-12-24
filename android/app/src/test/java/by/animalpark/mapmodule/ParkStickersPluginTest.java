package by.animalpark.mapmodule;

import static org.junit.Assert.*;

import java.util.List;
import org.junit.Test;

public class ParkStickersPluginTest {
    @Test public void acceptsEachOfTheTenRewardsForEachAnimal() {
        for (String animal : List.of("raccoon", "caracal", "capybara")) {
            for (String pose : List.of("hello", "love", "sleep", "walk")) {
                assertTrue(ParkStickersPlugin.isSticker(animal + "-" + pose + ".webp"));
            }
        }
        for (String name : List.of("raccoon-laugh", "raccoon-what", "raccoon-not-me", "raccoon-morning",
                "raccoon-running", "raccoon-where", "caracal-slyshal", "caracal-osuzhdayu", "caracal-denyak-net",
                "caracal-ya-vsyo", "caracal-shlyopnu", "caracal-pon", "capybara-mne-po-kayfu", "capybara-kapibardak",
                "capybara-uzhe-lechu", "capybara-ya-v-resurse", "capybara-popodrobnee", "capybara-reshaem-vopros")) {
            assertTrue(name, ParkStickersPlugin.isSticker(name + ".webp"));
        }
    }

    @Test public void rejectsPathsUrlsPhotosAndCrossAnimalPoses() {
        assertFalse(ParkStickersPlugin.isSticker(null));
        for (String name : List.of("", "../caracal-hello.webp", "assets/ar/caracal-hello.webp",
                "https://localhost/demo/assets/ar/raccoon-love.webp", "content://picker/path",
                "caracal-portrait.webp", "capybara-1.webp", "caracal-what.webp", "raccoon-pon.webp",
                "raccoon-walk.webp?size=512", "capybara-sleep.webp\n", "raccoon-hello.webp%00")) {
            assertFalse(name, ParkStickersPlugin.isSticker(name));
        }
    }

    @Test public void exportIsRestrictedToTheBundledTrail() {
        String path = "/demo/ar-animals.html";
        assertNotNull(VisitorPermissionGate.localPage("https://localhost" + path + "?animal=capybara#result", path));
        assertNotNull(VisitorPermissionGate.localPage("https://localhost:443" + path + "#more/fact-paws", path));
        for (String page : List.of("https://localhost/demo/index.html", "https://localhost/demo/%61r-animals.html",
                "https://localhost:8080" + path, "https://other.invalid" + path, "https://localhost@other.invalid" + path,
                "https://user@localhost" + path, "http://localhost" + path, "file://" + path)) {
            assertNull(page, VisitorPermissionGate.localPage(page, path));
        }
    }
}
