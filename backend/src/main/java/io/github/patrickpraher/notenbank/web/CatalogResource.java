package io.github.patrickpraher.notenbank.web;

import io.github.patrickpraher.notenbank.api.CatalogApi;
import io.github.patrickpraher.notenbank.api.model.CatalogImportRequest;
import io.github.patrickpraher.notenbank.api.model.CatalogSearchResult;
import io.github.patrickpraher.notenbank.api.model.ImportItem;
import io.github.patrickpraher.notenbank.service.CatalogService;

import java.io.IOException;
import java.io.UncheckedIOException;

public class CatalogResource implements CatalogApi {

    private final CatalogService catalog;

    public CatalogResource(CatalogService catalog) {
        this.catalog = catalog;
    }

    @Override
    public CatalogSearchResult searchCatalog(String q) {
        return catalog.search(q);
    }

    @Override
    public ImportItem importFromCatalog(CatalogImportRequest request) {
        try {
            return catalog.importPiece(request);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
