package by.animalpark.mapmodule;

import static by.animalpark.mapmodule.VisitorLink.*;
import static org.junit.Assert.*;

import java.util.List;
import org.junit.Test;

public class VisitorLinkTest {
    private static final String LOCAL = "https://localhost";

    @Test public void bundledDocumentsSupportHistoryAndDirectEntry() {
        for (String page : List.of("", "/", "/index.html", "/demo/index.html#park",
                "/demo/map.html?layout=map#map/1", "/demo/ar-animals.html", "/demo/ar-animals.html#camera",
                "/demo/ar-animals.html?animal=caracal#camera", "/demo/ar-animals.html?animal=raccoon#facts",
                "/demo/ar-animals.html?animal=capybara#camera", "/demo/ar-animals.html?animal=capybara#facts",
                "/demo/ar-animals.html?animal=capybara#quiz", "/demo/ar-animals.html#more/fact-paws")) {
            assertEquals(page, INTERNAL, classify(LOCAL + page, true, false));
            assertEquals(page, INTERNAL, classify(LOCAL + ":443" + page, true, true));
        }
    }

    @Test public void opensOnlyDeliberateExternalLinksOutsideTheWebView() {
        for (String url : List.of("https://t.me/addstickers/AnimalParkBy", "https://www.openstreetmap.org/copyright",
                "https://animal-park.by/tickets/stranicza-biletov.html?clear_date=1", "https://tickets.example.org/visit")) {
            assertEquals(url, WEB, classify(url, true, true));
            assertEquals(url, BLOCK, classify(url, true, false));
            assertEquals(url, BLOCK, classify(url, false, true));
        }
        assertEquals(PHONE, classify("tel:+375290000000", true, true));
        assertEquals(EMAIL, classify("mailto:team@example.org", true, true));
        assertEquals(BLOCK, classify("tel:+375290000000", true, false));
        assertEquals(BLOCK, classify("mailto:team@example.org", false, true));
    }

    @Test public void rejectsUnknownSchemesAmbiguousAddressesAndUnpackagedDocuments() {
        for (String url : List.of("http://localhost/demo/index.html", LOCAL + ":8080/demo/map.html",
                LOCAL + "/demo/data.json", "https://person@example.org/page", "https://example.org:99999/",
                "content://example.org/1", "file:///example", "data:text/plain,test", "unknown:link",
                "tel:1234?extra=1", "mailto:team@example.org?subject=other", "malformed URL", "")) {
            assertEquals(url, BLOCK, classify(url, true, true));
        }
        assertEquals(BLOCK, classify(null, true, true));
        assertEquals(BLOCK, classify(LOCAL + "/demo/map.html", false, true));
    }

    @Test public void unusedNativeProxiesDoNotMatchBundledResources() {
        for (String path : List.of("/_capacitor_file_/example", "/_capacitor_content_/example",
                "/_capacitor_http_interceptor_")) {
            assertTrue(path, isPrivateBridgePath(path));
        }
        assertFalse(isPrivateBridgePath("/demo/assets/ar/caracal-portrait.webp"));
        assertFalse(isPrivateBridgePath("/demo/assets/ar/capybara.glb"));
        assertFalse(isPrivateBridgePath("/demo/ar-animals.html"));
        assertFalse(isPrivateBridgePath(null));
    }
}
