package io.github.patrickpraher.notenbank.catalog;

import io.github.patrickpraher.notenbank.metadata.MusicBrainzClient;
import jakarta.ws.rs.WebApplicationException;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

/**
 * Polite HTTP for one catalogue: names the application in the User-Agent, waits between requests
 * and caps downloads. Only search words and ids of the catalogue are sent – nothing about the user.
 */
final class CatalogHttp {

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL).build();
    private final String name;
    private final long minInterval;
    private long lastRequest;

    CatalogHttp(String name, long minInterval) {
        this.name = name;
        this.minInterval = minInterval;
    }

    String text(String url) {
        HttpResponse<InputStream> res = send(url);
        try (InputStream in = res.body()) {
            return new String(in.readNBytes(4 * 1024 * 1024), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw upstream(e.getMessage());
        }
    }

    /** Downloads into a temporary file of at most {@code maxBytes}; the caller deletes it. */
    Path download(String url, long maxBytes) {
        HttpResponse<InputStream> res = send(url);
        try (InputStream in = res.body()) {
            Path tmp = Files.createTempFile("catalog-", ".bin");
            try (OutputStream out = Files.newOutputStream(tmp)) {
                byte[] buf = new byte[64 * 1024];
                long total = 0;
                for (int n; (n = in.read(buf)) > 0; ) {
                    total += n;
                    if (total > maxBytes) {
                        Files.deleteIfExists(tmp);
                        throw upstream("file larger than " + maxBytes / (1024 * 1024) + " MB");
                    }
                    out.write(buf, 0, n);
                }
            }
            return tmp;
        } catch (IOException e) {
            throw upstream(e.getMessage());
        }
    }

    private HttpResponse<InputStream> send(String url) {
        pace();
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
                .header("User-Agent", MusicBrainzClient.USER_AGENT).GET().build();
        HttpResponse<InputStream> res;
        try {
            res = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) {
            throw upstream(e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw upstream("interrupted");
        }
        if (res.statusCode() == 404) {
            close(res);
            throw new WebApplicationException("Not found at " + name, 404);
        }
        if (res.statusCode() != 200) {
            close(res);
            throw upstream("status " + res.statusCode());
        }
        return res;
    }

    private synchronized void pace() {
        long wait = lastRequest + minInterval - System.currentTimeMillis();
        if (wait > 0) {
            try {
                Thread.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        lastRequest = System.currentTimeMillis();
    }

    private static void close(HttpResponse<InputStream> res) {
        try {
            res.body().close();
        } catch (IOException ignored) {
            // nothing to do
        }
    }

    WebApplicationException upstream(String why) {
        return new WebApplicationException(name + " did not answer: " + why, 502);
    }
}
