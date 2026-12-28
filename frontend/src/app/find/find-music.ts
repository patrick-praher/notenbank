import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatFormField, MatLabel, MatPrefix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { CatalogService } from '../api/api/catalog.service';
import { CatalogEntry } from '../api/model/catalogEntry';
import { CatalogSource } from '../api/model/catalogSource';
import { ImportItem } from '../api/model/importItem';
import { SearchLink } from '../api/model/searchLink';
import { Preferences } from '../shared/view-settings';
import { searchUrl } from './search-links';
import { SearchLinksDialog } from './search-links-dialog';

const SOURCE_NAMES: Record<CatalogSource, string> = { MUTOPIA: 'Mutopia Project', IMSLP: 'IMSLP' };

/** Key of an entry, for the import state of each row. */
export function entryKey(e: CatalogEntry): string {
  return `${e.source}:${e.id}`;
}

/** Results by source, in the order the server sent them, sources without results left out. */
export function groupBySource(results: CatalogEntry[]): { source: CatalogSource; name: string; entries: CatalogEntry[] }[] {
  const groups = new Map<CatalogSource, CatalogEntry[]>();
  for (const e of results) {
    groups.set(e.source, [...(groups.get(e.source) ?? []), e]);
  }
  return [...groups].map(([source, entries]) => ({ source, name: SOURCE_NAMES[source], entries }));
}

/** Finding freely licensed sheet music in open catalogues (#87). */
@Component({
  selector: 'app-find-music',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, MatButton, MatFormField, MatLabel, MatPrefix, MatInput, MatIcon, MatProgressBar, MatProgressSpinner],
  templateUrl: './find-music.html',
  styleUrl: './find-music.scss',
})
export class FindMusic {
  private readonly catalog = inject(CatalogService);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly prefs = inject(Preferences);

  protected readonly query = signal('');
  protected readonly searching = signal(false);
  protected readonly searched = signal('');
  protected readonly results = signal<CatalogEntry[]>([]);
  protected readonly failed = signal<string[]>([]);
  protected readonly error = signal('');
  /** Import state per entry: running, or the piece it became. */
  protected readonly imports = signal<Record<string, 'running' | ImportItem>>({});
  protected readonly groups = computed(() => groupBySource(this.results()));
  /** Own search sites with the address for the words typed so far (null: words needed). */
  protected readonly links = computed(() =>
    this.prefs.value().searchLinks.map((link) => ({ link, href: searchUrl(link, this.query()) })));

  protected editLinks(): void {
    this.dialog.open<SearchLinksDialog, SearchLink[], SearchLink[]>(SearchLinksDialog, {
      data: this.prefs.value().searchLinks, autoFocus: 'first-tabbable',
    }).afterClosed().subscribe((links) => {
      if (links) this.prefs.update({ searchLinks: links });
    });
  }

  protected async search(): Promise<void> {
    const q = this.query().trim();
    if (q.length < 2 || this.searching()) return;
    this.searching.set(true);
    this.error.set('');
    try {
      const r = await firstValueFrom(this.catalog.searchCatalog({ q }));
      this.results.set(r.results);
      this.failed.set(r.failedSources.map((s) => SOURCE_NAMES[s]));
      this.searched.set(q);
    } catch {
      this.error.set($localize`Die Suche hat nicht geklappt. Bitte später noch einmal versuchen.`);
    } finally {
      this.searching.set(false);
    }
  }

  protected state(e: CatalogEntry): 'running' | ImportItem | undefined {
    return this.imports()[entryKey(e)];
  }

  protected isItem(s: 'running' | ImportItem | undefined): s is ImportItem {
    return typeof s === 'object';
  }

  protected async importEntry(e: CatalogEntry): Promise<void> {
    const key = entryKey(e);
    if (this.imports()[key]) return;
    this.imports.update((m) => ({ ...m, [key]: 'running' }));
    try {
      const item = await firstValueFrom(this.catalog.importFromCatalog({ catalogImportRequest: { source: e.source, id: e.id } }));
      this.imports.update((m) => ({ ...m, [key]: item }));
      const message = item.status === 'DUPLICATE'
        ? $localize`„${e.title}:title:“ ist schon in der Bibliothek.`
        : $localize`„${e.title}:title:“ importiert.`;
      this.snack.open(message, $localize`Öffnen`, { duration: 6000 }).onAction()
        .subscribe(() => this.router.navigate(['/pieces', item.pieceId]));
    } catch (err) {
      this.imports.update((m) => {
        const { [key]: _, ...rest } = m;
        return rest;
      });
      const upstream = err instanceof HttpErrorResponse && err.status === 502;
      this.snack.open(upstream
        ? $localize`${SOURCE_NAMES[e.source]}:source: antwortet gerade nicht. Bitte später noch einmal versuchen.`
        : $localize`Import hat nicht geklappt.`, undefined, { duration: 8000 });
    }
  }
}
