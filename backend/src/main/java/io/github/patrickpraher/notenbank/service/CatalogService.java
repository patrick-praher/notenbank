package io.github.patrickpraher.notenbank.service;

import io.github.patrickpraher.notenbank.api.model.CatalogEntry;
import io.github.patrickpraher.notenbank.api.model.CatalogImportRequest;
import io.github.patrickpraher.notenbank.api.model.CatalogSearchResult;
import io.github.patrickpraher.notenbank.api.model.CatalogSource;
import io.github.patrickpraher.notenbank.api.model.ImportItem;
import io.github.patrickpraher.notenbank.api.model.MetadataField;
import io.github.patrickpraher.notenbank.catalog.ImslpClient;
import io.github.patrickpraher.notenbank.catalog.MutopiaClient;
import io.github.patrickpraher.notenbank.domain.CreditRole;
import io.github.patrickpraher.notenbank.domain.MetadataSuggestionEntity;
import io.github.patrickpraher.notenbank.domain.PieceEntity;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.WebApplicationException;
import org.jboss.logging.Logger;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Finding pieces in open catalogues and importing freely licensed ones (#87). */
@ApplicationScoped
public class CatalogService {

    private static final Logger LOG = Logger.getLogger(CatalogService.class);
    private static final Set<MetadataField> SET_HERE = Set.of(MetadataField.TITLE, MetadataField.COMPOSER);

    private final MutopiaClient mutopia;
    private final ImslpClient imslp;
    private final ImportService imports;

    public CatalogService(MutopiaClient mutopia, ImslpClient imslp, ImportService imports) {
        this.mutopia = mutopia;
        this.imslp = imslp;
        this.imports = imports;
    }

    public CatalogSearchResult search(String words) {
        String q = words == null ? "" : words.strip();
        if (q.length() < 2) {
            throw new BadRequestException("Enter at least two letters");
        }
        CatalogSearchResult result = new CatalogSearchResult().results(new ArrayList<>()).failedSources(new ArrayList<>());
        collect(result, CatalogSource.MUTOPIA, mutopia::search, q);
        collect(result, CatalogSource.IMSLP, imslp::search, q);
        return result;
    }

    private static void collect(CatalogSearchResult result, CatalogSource source,
                                Function<String, List<CatalogEntry>> search, String q) {
        try {
            result.getResults().addAll(search.apply(q));
        } catch (RuntimeException e) {
            LOG.warnf("Catalogue %s failed: %s", source, e.getMessage());
            result.getFailedSources().add(source);
        }
    }

    public ImportItem importPiece(CatalogImportRequest request) throws IOException {
        if (request.getSource() != CatalogSource.MUTOPIA) {
            throw new BadRequestException("Only Mutopia pieces can be imported; open IMSLP works in the browser");
        }
        MutopiaClient.Piece piece = mutopia.fetch(request.getId());
        try {
            ImportItem item = imports.importFile(piece.pdf(), piece.filename());
            if (item.getStatus() == ImportItem.StatusEnum.REJECTED) {
                throw new WebApplicationException("Mutopia sent a file that could not be read: " + item.getMessage(), 502);
            }
            if (item.getStatus() == ImportItem.StatusEnum.CREATED) {
                QuarkusTransaction.requiringNew().run(() -> describe(item, piece));
            }
            return item;
        } finally {
            java.nio.file.Files.deleteIfExists(piece.pdf());
        }
    }

    /** Title, composer and where the piece came from, with its licence (kept in the notes). */
    private static void describe(ImportItem item, MutopiaClient.Piece piece) {
        PieceEntity p = PieceEntity.findById(item.getPieceId());
        p.title = cut(piece.title(), 300);
        if (piece.composer() != null) p.setNames(CreditRole.COMPOSER, List.of(piece.composer()));
        p.source = "Mutopia Project";
        p.notes = Stream.of(piece.details(), "Mutopia Project – " + piece.licence(), piece.url())
                .filter(s -> s != null && !s.isBlank()).collect(Collectors.joining("\n"));
        // guesses from the file would only contradict what the catalogue says
        MetadataSuggestionEntity.ofPiece(p.id).stream()
                .filter(s -> s.status == MetadataSuggestionEntity.Status.PENDING && SET_HERE.contains(s.field))
                .forEach(s -> s.status = MetadataSuggestionEntity.Status.REJECTED);
        p.touch();
    }

    private static String cut(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }
}
