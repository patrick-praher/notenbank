package io.github.patrickpraher.notenbank.catalog;

import io.github.patrickpraher.notenbank.api.model.CatalogEntry;
import io.github.patrickpraher.notenbank.api.model.CatalogSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.BadRequestException;
import org.apache.pdfbox.io.IOUtils;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The Mutopia Project (mutopiaproject.org): engravings in the public domain or under Creative
 * Commons, open to crawling. Searched through its result table; a piece is read from the RDF
 * file in its folder, which names the PDF (or a ZIP of PDFs for pieces with several parts).
 */
@ApplicationScoped
public class MutopiaClient {

    static final long MAX_DOWNLOAD = 60L * 1024 * 1024;
    static final long MAX_UNZIPPED = 150L * 1024 * 1024;
    static final int MAX_PARTS = 60;

    private static final Pattern ID = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_.\\-]*(/[A-Za-z0-9][A-Za-z0-9_.\\-]*){1,5}");
    private static final Pattern RESULT = Pattern.compile("<table class=\"table-bordered result-table\">(.*?)</table>\\s*</tr>",
            Pattern.DOTALL);
    private static final Pattern CELL = Pattern.compile("<td[^>]*>(.*?)</td>", Pattern.DOTALL);
    private static final Pattern FOLDER = Pattern.compile("href=\"[^\"]*/ftp/([^\"]+?)/\"");
    private static final Pattern LICENCE = Pattern.compile("href=\"[^\"]*legal\\.html[^\"]*\">([^<]+)<");
    private static final Pattern INFO = Pattern.compile("piece-info\\.cgi\\?id=(\\d+)");
    private static final Pattern RDF_FIELD = Pattern.compile("<mp:(\\w+)>(.*?)</mp:\\1>", Pattern.DOTALL);
    private static final Pattern NUMBER = Pattern.compile("-(\\d+)$");
    private static final Pattern PAGE_TITLE = Pattern.compile("<title>(.*?)</title>", Pattern.DOTALL);
    private static final Pattern LIFE = Pattern.compile("\\s*\\([^)]*\\d[^)]*\\)\\s*$");

    /** A piece ready for import: the caller deletes {@code pdf}. */
    public record Piece(String title, String composer, String details, String licence, String url, Path pdf,
                        String filename) {
    }

    private final String baseUrl;
    private final CatalogHttp http;

    public MutopiaClient(@ConfigProperty(name = "notenbank.catalog.mutopia.url", defaultValue = "https://www.mutopiaproject.org") String baseUrl,
                         @ConfigProperty(name = "notenbank.catalog.min-interval-ms", defaultValue = "1000") long minInterval) {
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.http = new CatalogHttp("Mutopia", minInterval);
    }

    public List<CatalogEntry> search(String words) {
        String html = http.text(baseUrl + "/cgibin/make-table.cgi?searchingfor=" + URLEncoder.encode(words, StandardCharsets.UTF_8));
        List<CatalogEntry> entries = new ArrayList<>();
        Matcher r = RESULT.matcher(html);
        while (r.find()) {
            String block = r.group(1);
            Matcher folder = FOLDER.matcher(block);
            if (!folder.find() || !ID.matcher(folder.group(1)).matches()) continue;
            List<String> cells = new ArrayList<>();
            for (Matcher c = CELL.matcher(block); c.find(); ) cells.add(Html.text(c.group(1)));
            if (cells.isEmpty() || cells.getFirst().isBlank()) continue;
            CatalogEntry e = new CatalogEntry().source(CatalogSource.MUTOPIA).id(folder.group(1))
                    .title(cells.getFirst()).importable(true);
            if (cells.size() > 1) e.composer(composer(cells.get(1)));
            e.details(details(cell(cells, 2), stripPrefix(cell(cells, 4), "for "), cell(cells, 6)));
            Matcher licence = LICENCE.matcher(block);
            if (licence.find()) e.licence(Html.text(licence.group(1)));
            Matcher info = INFO.matcher(block);
            e.url(info.find() ? baseUrl + "/cgibin/piece-info.cgi?id=" + info.group(1) : baseUrl + "/ftp/" + folder.group(1) + "/");
            entries.add(e);
        }
        return entries;
    }

    public Piece fetch(String id) {
        if (id == null || !ID.matcher(id).matches() || id.contains("..")) {
            throw new BadRequestException("Not a Mutopia piece: " + id);
        }
        String folder = baseUrl + "/ftp/" + id + "/";
        String name = id.substring(id.lastIndexOf('/') + 1);
        Map<String, String> rdf = new HashMap<>();
        for (Matcher m = RDF_FIELD.matcher(http.text(folder + name + ".rdf")); m.find(); ) {
            rdf.put(m.group(1), Html.text(m.group(2)));
        }
        String pdfName = rdf.getOrDefault("pdfFileA4", "");
        if (pdfName.isBlank() || pdfName.contains("/")) {
            throw http.upstream("no PDF for " + id);
        }
        String licence = rdf.getOrDefault("licence", "");
        if (licence.isBlank()) {
            throw http.upstream("no licence for " + id); // only openly licensed music is imported
        }
        String url = folder;
        String composer = rdf.getOrDefault("composer", "");
        Matcher number = NUMBER.matcher(rdf.getOrDefault("id", ""));
        if (number.find()) {
            url = baseUrl + "/cgibin/piece-info.cgi?id=" + number.group(1);
            String full = fullComposer(url);
            if (full != null) composer = full;
        }
        Path pdf = http.download(folder + pdfName, MAX_DOWNLOAD);
        try {
            if (pdfName.endsWith(".zip")) {
                Path joined = join(pdf);
                Files.deleteIfExists(pdf);
                pdf = joined;
            }
        } catch (IOException | RuntimeException e) {
            delete(pdf);
            throw e instanceof RuntimeException re ? re : http.upstream("parts could not be joined: " + e.getMessage());
        }
        String title = rdf.getOrDefault("title", name);
        return new Piece(title, composer.isBlank() ? null : composer,
                details(rdf.get("opus"), rdf.get("for"), rdf.get("style")), licence, url, pdf, name + ".pdf");
    }

    /** "by J. S. Bach (1685–1750)" → "J. S. Bach" */
    static String composer(String cell) {
        String c = LIFE.matcher(stripPrefix(cell, "by ")).replaceFirst("").strip();
        return c.isEmpty() ? null : c;
    }

    /** The composer's name from the title of the piece's page, "Air, by J. S. Bach (1685–1750)". */
    private String fullComposer(String infoUrl) {
        try {
            Matcher t = PAGE_TITLE.matcher(http.text(infoUrl));
            if (!t.find()) return null;
            String title = Html.text(t.group(1));
            int by = title.lastIndexOf(", by ");
            return by < 0 ? null : composer(title.substring(by + 2));
        } catch (RuntimeException e) {
            return null; // the short name from the RDF file will do
        }
    }

    /** Joins the PDFs of a ZIP (one per part) in name order into one PDF. */
    static Path join(Path zip) throws IOException {
        Map<String, Path> parts = new TreeMap<>();
        Path out = Files.createTempFile("mutopia-", ".pdf");
        try (ZipInputStream in = new ZipInputStream(Files.newInputStream(zip))) {
            long total = 0;
            for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                if (e.isDirectory() || !e.getName().toLowerCase().endsWith(".pdf")) continue;
                if (parts.size() >= MAX_PARTS) throw new IOException("too many parts");
                Path part = Files.createTempFile("mutopia-part-", ".pdf");
                parts.put(e.getName(), part);
                try (var os = Files.newOutputStream(part)) {
                    total += copyCapped(in, os, MAX_UNZIPPED - total);
                }
            }
            if (parts.isEmpty()) throw new IOException("no PDF in the ZIP file");
            PDFMergerUtility merger = new PDFMergerUtility();
            for (Path p : parts.values()) merger.addSource(p.toFile());
            merger.setDestinationFileName(out.toString());
            merger.mergeDocuments(IOUtils.createTempFileOnlyStreamCache());
            return out;
        } catch (IOException | RuntimeException e) {
            delete(out);
            throw e;
        } finally {
            parts.values().forEach(MutopiaClient::delete);
        }
    }

    private static long copyCapped(InputStream in, java.io.OutputStream out, long left) throws IOException {
        byte[] buf = new byte[64 * 1024];
        long n = 0;
        for (int r; (r = in.read(buf)) > 0; ) {
            n += r;
            if (n > left) throw new IOException("ZIP file too large");
            out.write(buf, 0, r);
        }
        return n;
    }

    private static String details(String... parts) {
        String d = String.join(" · ", Stream.of(parts).filter(p -> p != null && !p.isBlank()).map(String::strip).toList());
        return d.isEmpty() ? null : d;
    }

    private static String cell(List<String> cells, int i) {
        return i < cells.size() ? cells.get(i) : null;
    }

    private static String stripPrefix(String s, String prefix) {
        return s != null && s.startsWith(prefix) ? s.substring(prefix.length()) : s;
    }

    static void delete(Path p) {
        try {
            if (p != null) Files.deleteIfExists(p);
        } catch (IOException ignored) {
            // temp file, the OS cleans up
        }
    }
}
