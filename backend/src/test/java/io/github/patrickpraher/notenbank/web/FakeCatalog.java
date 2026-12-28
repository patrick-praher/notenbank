package io.github.patrickpraher.notenbank.web;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Response;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Stands in for mutopiaproject.org and imslp.org in tests (invented pieces, same page structure). */
@Path("/test-catalog")
public class FakeCatalog {

    static final List<String> REQUESTS = new CopyOnWriteArrayList<>();
    static volatile String userAgent;
    /** Differs per test run, so imports are never duplicates of an earlier run. */
    static final String MARKER = "Mutopia" + UUID.randomUUID().toString().substring(0, 8);

    @GET
    @Path("/mutopia/cgibin/make-table.cgi")
    @Produces("text/html")
    public String mutopiaSearch(@QueryParam("searchingfor") String words, @HeaderParam("User-Agent") String agent) {
        REQUESTS.add("mutopia search " + words);
        userAgent = agent;
        if (words.contains("nichts")) {
            return "<html><body><p>no matches</p></body></html>";
        }
        return """
                <html><body><table>
                <tr><td> <table class="table-bordered result-table"> <tr><td>Abendlied &amp; Ruf</td> <td>by G. Hoffmann (1801&ndash;1870)</td> <td>Op. 3</td> <td>&nbsp;</td> </tr><tr> <td>for Guitar</td> <td>&nbsp;</td> <td>Romantic</td> <td></td> </tr><tr> <td>Erstdruck 1840</td> <td><a href="../legal.html#publicdomain">Public Domain</a></td> <td><a href="piece-info.cgi?id=901">More Information</a></td> <td>2010/01/02</td> </tr><tr> <td>Download: <a href="https://www.mutopiaproject.org/ftp/HoffmannG/O3/abendlied/abendlied.ly">.ly file</a></td> <td><a href="https://www.mutopiaproject.org/ftp/HoffmannG/O3/abendlied/abendlied-preview.png">Preview image</a></td> <td><a href="https://www.mutopiaproject.org/ftp/HoffmannG/O3/abendlied/">Appropriate FTP area</a></td> </tr> </table> </tr></td>
                <tr><td> <table class="table-bordered result-table"> <tr><td>Seestück</td> <td>by Anonymous</td> <td>&nbsp;</td> <td>&nbsp;</td> </tr><tr> <td>for Orchestra</td> <td>&nbsp;</td> <td>Classical</td> <td></td> </tr><tr> <td>Handschrift</td> <td><a href="../legal.html#ccasa">Creative Commons Attribution-ShareAlike 4.0</a></td> <td><a href="piece-info.cgi?id=902">More Information</a></td> <td>2011/03/04</td> </tr><tr> <td class="zipped"><a href="https://www.mutopiaproject.org/ftp/Anonymous/see/see-a4-pdfs.zip">A4 .pdf files (zipped)</a></td> <td><a href="https://www.mutopiaproject.org/ftp/Anonymous/see/">Appropriate FTP area</a></td> </tr> </table> </tr></td>
                </table></body></html>""";
    }

    @GET
    @Path("/mutopia/cgibin/piece-info.cgi")
    @Produces("text/html")
    public String mutopiaInfo(@QueryParam("id") String id) {
        REQUESTS.add("mutopia info " + id);
        return "901".equals(id)
                ? "<html><head><title>Abendlied &amp; Ruf, by G. Hoffmann (1801&ndash;1870)</title></head><body></body></html>"
                : "<html><head><title>Seestück, by Anonymous</title></head></html>";
    }

    @GET
    @Path("/mutopia/ftp/{path: .+}")
    public Response mutopiaFile(@PathParam("path") String path) throws IOException {
        REQUESTS.add("mutopia file " + path);
        return switch (path) {
            case "HoffmannG/O3/abendlied/abendlied.rdf" -> rdf("Abendlied &amp; Ruf", "HoffmannG", "Op. 3", "Guitar",
                    "Public Domain", "abendlied-a4.pdf", "Mutopia-2010/01/02-901");
            case "HoffmannG/O3/abendlied/abendlied-a4.pdf" -> Response.ok(abendlied(), "application/pdf").build();
            case "Anonymous/see/see.rdf" -> rdf("Seestück", "Anonymous", "", "Orchestra",
                    "Creative Commons Attribution-ShareAlike 4.0", "see-a4-pdfs.zip", "Mutopia-2011/03/04-902");
            case "Anonymous/see/see-a4-pdfs.zip" -> Response.ok(zip(), "application/zip").build();
            case "Nolicence/x/x.rdf" -> rdf("Ohne", "X", "", "Piano", "", "x-a4.pdf", "Mutopia-2011/03/04-903");
            default -> Response.status(404).entity("not found").build();
        };
    }

    private static byte[] abendliedPdf;

    /** The same bytes on every download, like a real file. */
    private static synchronized byte[] abendlied() throws IOException {
        if (abendliedPdf == null) abendliedPdf = ImportResourceTest.pdf(MARKER + " Abendlied", 2);
        return abendliedPdf;
    }

    private static Response rdf(String title, String composer, String opus, String forWhat, String licence, String pdf, String id) {
        return Response.ok("""
                <?xml version="1.0"?>
                <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:mp="http://www.mutopiaproject.org/piece-data/0.1/">
                <rdf:Description rdf:about=".">
                    <mp:title>%s</mp:title>
                    <mp:composer>%s</mp:composer>
                    <mp:opus>%s</mp:opus>
                    <mp:for>%s</mp:for>
                    <mp:style>Romantic</mp:style>
                    <mp:licence>%s</mp:licence>
                    <mp:pdfFileA4>%s</mp:pdfFileA4>
                    <mp:id>%s</mp:id>
                </rdf:Description>
                </rdf:RDF>""".formatted(title, composer, opus, forWhat, licence, pdf, id), "application/rdf+xml").build();
    }

    private static byte[] zip() throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            // parts in the ZIP out of order: joined by name
            for (String part : List.of("see-violin.pdf", "see-cello.pdf", "readme.txt")) {
                zip.putNextEntry(new ZipEntry(part));
                zip.write(part.endsWith(".pdf") ? ImportResourceTest.pdf(MARKER + " " + part, part.contains("violin") ? 3 : 1)
                        : "hello".getBytes());
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    @GET
    @Path("/imslp/api.php")
    @Produces("application/json")
    public Response imslpSearch(@QueryParam("srsearch") String words, @QueryParam("list") String list) {
        REQUESTS.add("imslp search " + words);
        if (words.contains("kaputt")) {
            return Response.status(503).entity("{}").build();
        }
        return Response.ok("""
                {"query":{"search":[
                  {"ns":0,"title":"Abendlied, Op.3 (Hoffmann, Greta)","snippet":"|Work Title=Abendlied"},
                  {"ns":0,"title":"Evening Song (Hoffmann, Greta)","snippet":"#REDIRECT [[Abendlied, Op.3 (Hoffmann, Greta)]]"},
                  {"ns":0,"title":"Abendlied (Hoffmann)","snippet":"{{PopSection|Abendlied, Op.3 (Hoffmann, Greta)}}"},
                  {"ns":0,"title":"Liste der Lieder","snippet":"list"}
                ]}}""").build();
    }
}
