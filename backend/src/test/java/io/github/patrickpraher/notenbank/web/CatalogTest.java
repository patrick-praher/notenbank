package io.github.patrickpraher.notenbank.web;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertTrue;

@QuarkusTest
class CatalogTest {

    @Test
    void searchesMutopiaAndImslp() {
        given().queryParam("q", "Abendlied").when().get("/api/v1/catalog/search")
                .then().statusCode(200)
                .body("failedSources", empty())
                .body("results", hasSize(3))
                .body("results[0].source", is("MUTOPIA"))
                .body("results[0].id", is("HoffmannG/O3/abendlied"))
                .body("results[0].title", is("Abendlied & Ruf"))
                .body("results[0].composer", is("G. Hoffmann"))
                .body("results[0].details", is("Op. 3 · Guitar · Romantic"))
                .body("results[0].licence", is("Public Domain"))
                .body("results[0].url", containsString("/piece-info.cgi?id=901"))
                .body("results[0].importable", is(true))
                .body("results[1].composer", is("Anonymous"))
                .body("results[1].licence", is("Creative Commons Attribution-ShareAlike 4.0"))
                // redirects, pointers and pages that are not works are left out
                .body("results[2].source", is("IMSLP"))
                .body("results[2].title", is("Abendlied, Op.3"))
                .body("results[2].composer", is("Greta Hoffmann"))
                .body("results[2].url", containsString("/wiki/Abendlied,_Op.3_(Hoffmann,_Greta)"))
                .body("results[2].importable", is(false));
        assertTrue(FakeCatalog.userAgent.startsWith("Notenbank/"), FakeCatalog.userAgent);
    }

    @Test
    void aSourceThatFailsIsNamedAndTheOthersStillAnswer() {
        given().queryParam("q", "kaputt nichts").when().get("/api/v1/catalog/search")
                .then().statusCode(200)
                .body("results", empty())
                .body("failedSources", contains("IMSLP"));
    }

    @Test
    void tooShortSearchIsRejected() {
        given().queryParam("q", " a ").when().get("/api/v1/catalog/search").then().statusCode(400);
    }

    @Test
    void importsAMutopiaPieceWithComposerSourceAndLicence() {
        String pieceId = given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "HoffmannG/O3/abendlied"))
                .when().post("/api/v1/catalog/import")
                .then().statusCode(200)
                .body("status", is("CREATED"))
                .extract().path("pieceId");
        given().get("/api/v1/pieces/" + pieceId).then().statusCode(200)
                .body("title", is("Abendlied & Ruf"))
                .body("composers", contains("G. Hoffmann"))
                .body("source", is("Mutopia Project"))
                .body("notes", containsString("Public Domain"))
                .body("notes", containsString("piece-info.cgi?id=901"))
                .body("files[0].filename", is("abendlied.pdf"))
                .body("files[0].pageCount", is(2));

        // the same file again: no second piece
        given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "HoffmannG/O3/abendlied"))
                .when().post("/api/v1/catalog/import")
                .then().statusCode(200)
                .body("status", is("DUPLICATE"))
                .body("pieceId", is(pieceId));
    }

    @Test
    void partsInAZipBecomeOnePdf() {
        String pieceId = given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "Anonymous/see"))
                .when().post("/api/v1/catalog/import")
                .then().statusCode(200).body("status", is("CREATED"))
                .extract().path("pieceId");
        given().get("/api/v1/pieces/" + pieceId).then().statusCode(200)
                .body("title", is("Seestück"))
                .body("notes", containsString("Creative Commons Attribution-ShareAlike 4.0"))
                .body("files", hasSize(1))
                .body("files[0].pageCount", is(4));
    }

    @Test
    void onlyOpenMutopiaPiecesAreImported() {
        given().contentType(ContentType.JSON).body(Map.of("source", "IMSLP", "id", "Abendlied, Op.3 (Hoffmann, Greta)"))
                .when().post("/api/v1/catalog/import").then().statusCode(400);
        given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "../../etc/passwd"))
                .when().post("/api/v1/catalog/import").then().statusCode(400);
        given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "Unknown/piece"))
                .when().post("/api/v1/catalog/import").then().statusCode(404);
        // no licence named: not imported
        given().contentType(ContentType.JSON).body(Map.of("source", "MUTOPIA", "id", "Nolicence/x"))
                .when().post("/api/v1/catalog/import").then().statusCode(502);
    }
}
