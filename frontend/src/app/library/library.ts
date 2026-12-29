import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatMenuModule } from '@angular/material/menu';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom, Subscription } from 'rxjs';
import {
  Collection, CollectionFilter, CollectionsService, Facets, FacetsService, ImportItem, ImportService, Instrument,
  ListPiecesRequestParams, PieceSort, PieceSummary, PieceType, PiecesService,
} from '../api';
import { NameDialog, NameDialogData } from '../shared/name-dialog';
import { OfflineStore, unreachable } from '../shared/offline';
import { normalizeFilter, sameFilter } from './collections';
import { thumbnailUrl } from '../shared/urls';
import { INSTRUMENT_LABELS, SORT_LABELS, TYPE_LABELS } from '../shared/labels';
import { Auth } from '../auth/auth';
import { BulkEdit } from './bulk-edit';
import { Preferences } from '../shared/view-settings';
import { barBackground, colourIndex, pieceColours } from '../shared/label-colors';
import { AddToSetlist } from '../setlists/add-to-setlist';

/** Holding a card this long starts selecting */
const LONG_PRESS_MS = 500;

interface Filters {
  type?: PieceType;
  instrument?: Instrument;
  artist?: string;
  composer?: string;
  genre?: string;
  tag?: string;
  key?: string;
  favourite?: boolean;
  played?: boolean;
  /** only pieces others share with the user (#34) */
  shared?: boolean;
}

/** How many recently played pieces the library shows on top */
const RECENT = 12;

const PAGE_SIZE = 48;

/** What the library shows: everything or one of the built-in collections */
export type LibraryView = 'all' | 'favourite' | 'played' | 'shared' | 'offline';

/** The filters that show as removable chips while the filter panel is closed */
const FIELD_KEYS = ['type', 'instrument', 'artist', 'composer', 'genre', 'tag', 'key'] as const;
type FieldKey = (typeof FIELD_KEYS)[number];

@Component({
  selector: 'app-library',
  imports: [
    RouterLink, NgTemplateOutlet, A11yModule, FormsModule, MatButtonModule, MatFormFieldModule, MatIconModule,
    MatInputModule, MatProgressBarModule, MatSelectModule, MatSnackBarModule, MatMenuModule, BulkEdit, AddToSetlist,
  ],
  host: { '(document:keydown.escape)': 'stopSelecting()' },
  templateUrl: './library.html',
  styleUrls: ['./library.scss', './library-drawer.scss'],
})
export class Library {
  readonly editLabel = (title: string) => $localize`${title}:title: bearbeiten`;
  private readonly piecesApi = inject(PiecesService);
  private readonly facetsApi = inject(FacetsService);
  private readonly importApi = inject(ImportService);
  private readonly snack = inject(MatSnackBar);
  private readonly collectionsApi = inject(CollectionsService);
  private readonly dialog = inject(MatDialog);
  readonly offline = inject(OfflineStore);
  private readonly prefs = inject(Preferences);
  /** the colours chosen for genres and tags, looked up per piece */
  private readonly colours = computed(() => colourIndex(this.prefs.value().labelColors));
  readonly auth = inject(Auth);
  /** the pieces kept on this device (#28); switched on by itself when the server cannot be reached */
  readonly offlineOnly = signal(false);
  readonly unreachable = signal(false);
  readonly shown = computed(() => {
    if (!this.offlineOnly()) return this.items();
    const q = this.query().trim().toLowerCase();
    return this.offline.pieces().filter((p) => !q
      || [p.title, ...(p.artists ?? []), ...(p.composers ?? [])].some((t) => t.toLowerCase().includes(q)));
  });
  readonly shownTotal = computed(() => (this.offlineOnly() ? this.shown().length : this.total()));
  readonly favouriteLabel = (p: PieceSummary) => p.favourite ? $localize`${p.title}:title: aus den Favoriten entfernen` : $localize`${p.title}:title: zu den Favoriten`;
  readonly collectionMenuLabel = (name: string) => $localize`Sammlung ${name}:name: bearbeiten`;

  readonly typeLabels = TYPE_LABELS;
  readonly instrumentLabels = INSTRUMENT_LABELS;
  readonly sortLabels = SORT_LABELS;
  readonly sorts = Object.keys(SORT_LABELS) as PieceSort[];
  readonly viewLabels: Record<LibraryView, string> = {
    all: $localize`Alle Stücke`, favourite: $localize`Favoriten`, played: $localize`Zuletzt gespielt`,
    shared: $localize`Mit mir geteilt`, offline: $localize`Offline verfügbar`,
  };
  readonly viewIcons: Record<LibraryView, string> = {
    all: 'library_music', favourite: 'star', played: 'history', shared: 'group', offline: 'offline_pin',
  };
  private readonly fieldLabels: Record<FieldKey, string> = {
    type: $localize`Art`, instrument: $localize`Instrument`, artist: $localize`Künstler`, composer: $localize`Komponist`,
    genre: $localize`Genre`, tag: $localize`Tag`, key: $localize`Tonart`,
  };

  readonly query = signal('');
  private readonly debouncedQuery = signal('');
  readonly filters = signal<Filters>({});
  readonly sort = signal<PieceSort | undefined>(undefined);
  readonly view = signal<'grid' | 'list'>(
    (localStorage.getItem('notenbank.libraryView') as 'grid' | 'list') ?? 'grid');

  readonly items = signal<PieceSummary[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly uploading = signal(false);
  /** Upload progress 0–100 while sending; null once the server is processing the files */
  readonly uploadPercent = signal<number | null>(null);
  readonly dragOver = signal(false);
  readonly facets = signal<Facets | undefined>(undefined);
  readonly hasMore = computed(() => this.items().length < this.total());
  /** Selection mode for bulk editing: tapping selects instead of opening */
  readonly selecting = signal(false);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly selectedIds = computed(() => [...this.selected()]);
  readonly bulkOpen = signal(false);
  private press?: { id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> };
  private suppressClick = false;

  readonly activeFilterCount = computed(() => Object.values(this.filters()).filter((v) => v).length);
  /** set fields behind the filter button */
  readonly fieldFilterCount = computed(() => this.activeChips().length);
  /** the set filter fields, shown as chips that remove them */
  readonly activeChips = computed(() => {
    const f = this.filters();
    return FIELD_KEYS.filter((k) => f[k]).map((key) => {
      const value = f[key]!;
      const shown = key === 'type' ? this.label(TYPE_LABELS, value) : key === 'instrument' ? this.label(INSTRUMENT_LABELS, value) : value;
      return { key, text: `${this.fieldLabels[key]}: ${shown}` };
    });
  });
  readonly removeFilterLabel = (text: string) => $localize`Filter ${text}:filter: entfernen`;
  readonly filterLabel = computed(() => {
    const n = this.fieldFilterCount();
    return n ? $localize`Filter (${n}:count: aktiv)` : $localize`Filter`;
  });
  readonly sortMenuLabel = computed(() => $localize`Sortierung: ${this.sort() ? SORT_LABELS[this.sort()!] : $localize`Automatisch`}:sort:`);
  readonly viewToggleLabel = computed(() => (this.view() === 'grid' ? $localize`Als Liste anzeigen` : $localize`Als Kacheln anzeigen`));
  /** the built-in collection shown now */
  readonly currentView = computed<LibraryView>(() => {
    const f = this.filters();
    if (this.offlineOnly()) return 'offline';
    if (f.played) return 'played';
    if (f.favourite) return 'favourite';
    if (f.shared) return 'shared';
    return 'all';
  });
  /** the choices in the view menu: sharing only with sign-in, offline only with pieces kept on the device */
  readonly views = computed<LibraryView[]>(() => {
    const list: LibraryView[] = ['all', 'favourite', 'played'];
    if (this.auth.user()?.authEnabled) list.push('shared');
    if (this.offline.pieces().length || this.offlineOnly()) list.push('offline');
    return list;
  });
  readonly viewMenuLabel = computed(() =>
    $localize`Anzeigen: ${this.activeCollection()?.name ?? this.viewLabels[this.currentView()]}:view:`);
  readonly searching = computed(() => this.activeFilterCount() > 0 || !!this.query().trim());

  /** saved searches (#36) */
  readonly collections = signal<Collection[]>([]);
  readonly currentFilter = computed<CollectionFilter>(() => normalizeFilter({
    q: this.debouncedQuery() || undefined, ...this.filters(), sort: this.sort(),
  }));
  /** the saved search that is shown now */
  readonly activeCollection = computed(() => this.collections().find((c) => sameFilter(c.filter, this.currentFilter())));
  readonly recent = signal<PieceSummary[]>([]);
  /** the filter fields are folded away behind a button */
  readonly filtersOpen = signal(false);
  /** phones: view, sorting and filters live in a side panel */
  readonly drawerOpen = signal(false);
  /** what the side panel changes from the plain library */
  readonly drawerCount = computed(() => this.fieldFilterCount() + (this.sort() ? 1 : 0)
    + (this.activeCollection() || this.currentView() !== 'all' ? 1 : 0));
  readonly drawerLabel = computed(() => {
    const n = this.drawerCount();
    return n ? $localize`Anzeigen & Filter (${n}:count: aktiv)` : $localize`Anzeigen & Filter`;
  });
  /** the recently played strip can be folded; remembered on this device */
  readonly recentOpen = signal(localStorage.getItem('notenbank.recentOpen') !== 'false');
  readonly showRecent = computed(() => !this.searching() && !this.sort() && !this.selecting() && !this.offlineOnly()
    && this.recent().length > 0);

  private page = 0;
  private request?: Subscription;
  private debounce?: ReturnType<typeof setTimeout>;

  constructor() {
    // reload from the first page whenever search, filters or sort change
    effect(() => {
      const params = this.params();
      untracked(() => this.load(params, true));
    });
    effect(() => localStorage.setItem('notenbank.libraryView', this.view()));
    effect(() => localStorage.setItem('notenbank.recentOpen', String(this.recentOpen())));
    this.loadFacets();
    this.loadCollections();
    this.loadRecent();
  }

  private readonly params = computed<ListPiecesRequestParams>(() => ({
    q: this.debouncedQuery() || undefined,
    sort: this.sort(),
    ...this.filters(),
    size: PAGE_SIZE,
  }));

  onQuery(value: string): void {
    this.query.set(value);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.debouncedQuery.set(value.trim()), 250);
  }

  setFilter<K extends keyof Filters>(key: K, value: Filters[K] | undefined): void {
    this.filters.update((f) => ({ ...f, [key]: value || undefined }));
  }

  clearFilters(): void {
    this.filters.set({});
    this.query.set('');
    this.debouncedQuery.set('');
  }

  // ---- favourites, recently played, saved searches (#36) ------------------------

  /**
   * Shows everything or one built-in collection; search and filter fields stay.
   * Coming from a saved search starts fresh.
   */
  chooseView(view: LibraryView): void {
    if (this.activeCollection()) {
      this.clearFilters();
      this.sort.set(undefined);
    }
    const wasPlayed = !!this.filters().played;
    this.offlineOnly.set(view === 'offline');
    this.filters.update((f) => ({
      ...f,
      favourite: view === 'favourite' || undefined,
      played: view === 'played' || undefined,
      shared: view === 'shared' || undefined,
    }));
    if (view === 'played') this.sort.set(PieceSort.LAST_PLAYED);
    else if (wasPlayed && this.sort() === PieceSort.LAST_PLAYED) this.sort.set(undefined);
  }

  /** Marks pieces others share with the user, and own pieces that are shared (#34) */
  sharingLabel(p: PieceSummary): string | null {
    if (p.ownerName) return this.sharedBy(p.ownerName);
    return p.shared ? $localize`Geteilt` : null;
  }

  sharedBy(name: string): string {
    return $localize`Geteilt von ${name}:name:`;
  }

  /** Shows the saved search */
  applyCollection(c: Collection): void {
    this.offlineOnly.set(false);
    const { q, sort, ...filters } = normalizeFilter(c.filter);
    this.filters.set(filters as Filters);
    this.query.set(q ?? '');
    this.debouncedQuery.set(q ?? '');
    this.sort.set(sort);
  }

  async saveCollection(): Promise<void> {
    const name = await this.askName({ title: $localize`Suche speichern`, action: $localize`Speichern`, name: this.query().trim(),
      placeholder: $localize`z. B. Advent, Hochzeit, Gitarre leicht` });
    if (!name) return;
    try {
      const c = await firstValueFrom(this.collectionsApi.createCollection({ collectionInput: { name, filter: this.currentFilter() } }));
      this.collections.update((list) => sortByName([...list, c]));
      this.snack.open($localize`Als Sammlung „${name}:name:“ gespeichert`, undefined, { duration: 3000 });
    } catch (e) {
      this.error(e as HttpErrorResponse);
    }
  }

  async renameCollection(c: Collection): Promise<void> {
    const name = await this.askName({ title: $localize`Sammlung umbenennen`, action: $localize`Umbenennen`, name: c.name });
    if (!name || name === c.name) return;
    this.updateCollection(c, { name, filter: c.filter });
  }

  /** Saves what is shown now (after changing filters) into the collection */
  overwriteCollection(c: Collection): void {
    this.updateCollection(c, { name: c.name, filter: this.currentFilter() });
  }

  deleteCollection(c: Collection): void {
    this.collectionsApi.deleteCollection({ collectionId: c.id }).subscribe({
      next: () => {
        this.collections.update((list) => list.filter((x) => x.id !== c.id));
        this.snack.open($localize`Sammlung „${c.name}:name:“ gelöscht`, $localize`Rückgängig`, { duration: 6000 }).onAction()
          .subscribe(() => this.collectionsApi.createCollection({ collectionInput: { name: c.name, filter: c.filter } })
            .subscribe((back) => this.collections.update((list) => sortByName([...list, back]))));
      },
      error: (e: HttpErrorResponse) => this.error(e),
    });
  }

  toggleFavourite(event: Event, p: PieceSummary): void {
    event.preventDefault();
    event.stopPropagation();
    const favourite = !p.favourite;
    const flip = (list: PieceSummary[]) => list.map((x) => (x.id === p.id ? { ...x, favourite } : x));
    this.items.update(flip);
    this.recent.update(flip);
    const call = favourite ? this.piecesApi.addFavourite({ pieceId: p.id }) : this.piecesApi.removeFavourite({ pieceId: p.id });
    call.subscribe({
      error: (e: HttpErrorResponse) => {
        const back = (list: PieceSummary[]) => list.map((x) => (x.id === p.id ? { ...x, favourite: !favourite } : x));
        this.items.update(back);
        this.recent.update(back);
        this.error(e);
      },
    });
  }

  private updateCollection(c: Collection, input: { name: string; filter: CollectionFilter }): void {
    this.collectionsApi.updateCollection({ collectionId: c.id, collectionInput: input }).subscribe({
      next: (saved) => this.collections.update((list) => sortByName(list.map((x) => (x.id === saved.id ? saved : x)))),
      error: (e: HttpErrorResponse) => this.error(e),
    });
  }

  private askName(data: NameDialogData): Promise<string | undefined> {
    return firstValueFrom(this.dialog.open<NameDialog, NameDialogData, string>(NameDialog, { data }).afterClosed());
  }

  private loadCollections(): void {
    this.collectionsApi.listCollections().subscribe({ next: (list) => this.collections.set(list), error: () => undefined });
  }

  private loadRecent(): void {
    this.piecesApi.listPieces({ played: true, sort: PieceSort.LAST_PLAYED, size: RECENT })
      .subscribe({ next: (page) => this.recent.set(page.items), error: () => undefined });
  }

  loadMore(): void {
    this.load(this.params(), false);
  }

  label(labels: Record<string, string>, value: string): string {
    return labels[value] ?? value;
  }

  /** Pieces with a sheet file open in the viewer, others in the editor. */
  startSelecting(): void {
    this.selecting.set(true);
  }

  /** Escape: closes the side panel, then the bulk editor, then selecting */
  stopSelecting(): void {
    if (this.drawerOpen()) {
      this.drawerOpen.set(false);
      return;
    }
    if (this.bulkOpen()) {
      this.bulkOpen.set(false);
      return;
    }
    this.selecting.set(false);
    this.selected.set(new Set());
  }

  isSelected(p: PieceSummary): boolean {
    return this.selected().has(p.id);
  }

  toggleSelected(id: string): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  selectAll(): void {
    this.selected.set(new Set(this.shown().map((p) => p.id)));
  }

  /** In selection mode the card is no link: Enter and Space select it */
  onCardKey(event: Event, p: PieceSummary): void {
    if (!this.selecting()) return;
    event.preventDefault();
    this.toggleSelected(p.id);
  }

  /**
   * In selection mode a tap selects (the link is switched off then, RouterLink ignores
   * preventDefault); the click ending the long press that started it must not toggle again.
   */
  onCardClick(event: MouseEvent, p: PieceSummary): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      event.preventDefault();
      return;
    }
    if (this.selecting()) {
      event.preventDefault();
      this.toggleSelected(p.id);
    }
  }

  onCardDown(event: PointerEvent, p: PieceSummary): void {
    if (!event.isPrimary || event.pointerType === 'mouse' || this.selecting()) return;
    this.cancelPress();
    this.press = { id: p.id, x: event.clientX, y: event.clientY, timer: setTimeout(() => this.longPress(p), LONG_PRESS_MS) };
  }

  /**
   * Android fires contextmenu (the link menu) on a long press, about when the timer would:
   * during a touch press it starts selecting instead. A right click with the mouse is left alone.
   */
  onCardContext(event: MouseEvent, p: PieceSummary): void {
    if (this.press?.id === p.id) {
      event.preventDefault();
      this.longPress(p);
    } else if (this.selecting()) {
      event.preventDefault();
    }
  }

  private longPress(p: PieceSummary): void {
    this.cancelPress();
    this.suppressClick = true;
    this.selecting.set(true);
    this.toggleSelected(p.id);
  }

  onCardMove(event: PointerEvent): void {
    if (this.press && Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > 10) this.cancelPress();
  }

  cancelPress(): void {
    if (this.press) clearTimeout(this.press.timer);
    this.press = undefined;
  }

  bulkDone(updated: number): void {
    this.bulkOpen.set(false);
    this.stopSelecting();
    this.snack.open(updated === 1 ? $localize`1 Stück geändert` : $localize`${updated}:count: Stücke geändert`, undefined, { duration: 3000 });
    this.load(this.params(), true);
    this.loadFacets();
  }

  open(p: PieceSummary): string[] {
    if (p.type === PieceType.CHORD_SHEET) return ['/pieces', p.id, 'chords'];
    return p.firstFileId ? ['/pieces', p.id, 'play'] : ['/pieces', p.id];
  }

  /** The bar at the left edge in the colours of its genres and tags; null without colours */
  bar(p: PieceSummary): string | null {
    return barBackground(pieceColours(this.colours(), p));
  }

  thumb(p: PieceSummary): string | undefined {
    return p.firstFileId ? thumbnailUrl(p.id, p.firstFileId) : undefined;
  }

  people(p: PieceSummary): string {
    return [...(p.artists ?? []), ...(p.composers ?? [])].join(', ');
  }

  private load(params: ListPiecesRequestParams, reset: boolean): void {
    this.request?.unsubscribe();
    if (reset) this.page = 0;
    this.loading.set(true);
    this.request = this.piecesApi.listPieces({ ...params, page: this.page }).subscribe({
      next: (res) => {
        this.items.update((items) => (reset ? res.items : [...items, ...res.items]));
        if (this.unreachable()) {
          this.unreachable.set(false);
          this.offlineOnly.set(false);
        }
        this.total.set(res.totalItems);
        this.page++;
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.loading.set(false);
        if (unreachable(e)) {
          // no connection: show what is kept on this device
          this.unreachable.set(true);
          this.offlineOnly.set(true);
          return;
        }
        this.error(e);
      },
    });
  }

  private loadFacets(): void {
    this.facetsApi.getFacets().subscribe({ next: (f) => this.facets.set(f), error: () => undefined });
  }

  // ---- upload --------------------------------------------------------------

  onFilesSelected(input: HTMLInputElement): void {
    if (input.files?.length) this.upload(Array.from(input.files));
    input.value = '';
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length) this.upload(files);
  }

  onDragOver(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dragOver.set(true);
    }
  }

  private upload(files: File[]): void {
    this.uploading.set(true);
    this.uploadPercent.set(0);
    this.importApi.importFiles({ files }, 'events', true).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          const percent = event.total ? Math.round((100 * event.loaded) / event.total) : 0;
          // at 100 % the server still extracts thumbnails: show it as busy
          this.uploadPercent.set(percent < 100 ? percent : null);
        } else if (event.type === HttpEventType.Response && event.body) {
          this.uploading.set(false);
          this.uploadPercent.set(null);
          this.snack.open(this.summary(event.body.items), 'OK', { duration: 6000 });
          this.load(this.params(), true);
          this.loadFacets();
        }
      },
      error: (e: HttpErrorResponse) => {
        this.uploading.set(false);
        this.uploadPercent.set(null);
        this.error(e);
      },
    });
  }

  private summary(items: ImportItem[]): string {
    const count = (s: string) => items.filter((i) => i.status === s).length;
    const parts = [$localize`${count('CREATED')}:count: importiert`];
    if (count('DUPLICATE')) parts.push($localize`${count('DUPLICATE')}:count: bereits vorhanden`);
    if (count('REJECTED')) parts.push($localize`${count('REJECTED')}:count: abgelehnt (nur PDF, PNG, JPEG)`);
    return parts.join(', ');
  }

  private error(e: HttpErrorResponse | Error): void {
    const detail = (e instanceof HttpErrorResponse ? e.error?.detail : undefined) ?? e.message;
    this.snack.open($localize`Fehler: ${detail}:detail:`, 'OK', { duration: 8000 });

  }
}

function sortByName(list: Collection[]): Collection[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}
