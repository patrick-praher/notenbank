package io.github.patrickpraher.notenbank.catalog;

import io.github.patrickpraher.notenbank.api.model.CatalogEntry;
import io.github.patrickpraher.notenbank.api.model.CatalogSource;
import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * IMSLP (imslp.org), searched through its MediaWiki API. Its downloads sit behind a bot check and
 * a copyright notice that depends on the country, so works are only linked: the user opens the
 * page, downloads in the browser and uploads the file as usual.
 */
@ApplicationScoped
public class ImslpClient {

    private static final Pattern WORK = Pattern.compile("^(.+) \\(([^()]+)\\)$");

    private final ObjectMapper json;
    private final String baseUrl;
    private final CatalogHttp http;

    public ImslpClient(ObjectMapper json,
                       @ConfigProperty(name = "notenbank.catalog.imslp.url", defaultValue = "https://imslp.org") String baseUrl,
                       @ConfigProperty(name = "notenbank.catalog.min-interval-ms", defaultValue = "1000") long minInterval) {
        this.json = json;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.http = new CatalogHttp("IMSLP", minInterval);
    }

    public List<CatalogEntry> search(String words) {
        String body = http.text(baseUrl + "/api.php?action=query&list=search&srnamespace=0&srlimit=20&format=json&srsearch="
                + URLEncoder.encode(words, StandardCharsets.UTF_8));
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (RuntimeException e) {
            throw http.upstream("unexpected answer");
        }
        List<CatalogEntry> entries = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (JsonNode hit : root.path("query").path("search")) {
            String title = hit.path("title").asString("");
            String snippet = hit.path("snippet").asString("");
            // redirects and pointers to other pages are not works of their own
            if (title.isBlank() || snippet.contains("#REDIRECT") || snippet.contains("{{PopSection")) continue;
            Matcher m = WORK.matcher(title);
            if (!m.matches() || !seen.add(title)) continue;
            entries.add(new CatalogEntry().source(CatalogSource.IMSLP).id(title).title(m.group(1))
                    .composer(name(m.group(2))).url(pageUrl(title)).importable(false));
        }
        return entries;
    }

    /** "Bach, Johann Sebastian" → "Johann Sebastian Bach" */
    static String name(String lastFirst) {
        int comma = lastFirst.indexOf(", ");
        return comma < 0 ? lastFirst.strip() : (lastFirst.substring(comma + 2) + " " + lastFirst.substring(0, comma)).strip();
    }

    String pageUrl(String title) {
        return baseUrl + "/wiki/" + URLEncoder.encode(title.replace(' ', '_'), StandardCharsets.UTF_8)
                .replace("%2C", ",").replace("%28", "(").replace("%29", ")");
    }
}
