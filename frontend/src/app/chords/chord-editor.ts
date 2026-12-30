import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { AuthService, ChordSheetsService, Instrument, Piece, PieceType, PiecesService, Problem } from '../api';
import { onBeforeLogin } from '../auth/login-redirect';
import { parseChordPro } from './chordpro';
import { convertToChordPro } from './convert';
import { SongView } from './song-view';

export const CHORD_FILE_TYPES = '.txt,.cho,.chordpro,.chopro,.crd,.pro,text/plain';

/** What was typed, kept in the tab while the login reloads the page (an expired session on saving). */
const DRAFT_KEY = 'notenbank.chordDraft';
interface Draft {
  path: string;
  text: string;
  title: string;
  artist: string;
  /** the piece was already created before the session ran out: save into it, not a second one */
  created?: string;
}

/**
 * Paste or upload a song – "chords over lyrics" text is converted to ChordPro – with a live
 * preview. Without a route id a new piece is created.
 */
@Component({
  selector: 'app-chord-editor',
  imports: [
    RouterLink, FormsModule, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatIconModule,
    MatInputModule, MatProgressBarModule, MatSnackBarModule, SongView,
  ],
  templateUrl: './chord-editor.html',
  styleUrl: './chord-editor.scss',
})
export class ChordEditor {
  private readonly piecesApi = inject(PiecesService);
  private readonly sheetsApi = inject(ChordSheetsService);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly auth = inject(AuthService);

  /** Route parameter; absent for a new song */
  readonly id = input<string>();

  readonly piece = signal<Piece | undefined>(undefined);
  readonly text = signal('');
  readonly title = signal('');
  readonly artist = signal('');
  readonly saving = signal(false);
  readonly loading = signal(false);
  readonly tab = signal<'preview' | 'chordpro'>('preview');
  readonly accept = CHORD_FILE_TYPES;

  readonly conversion = computed(() => convertToChordPro(this.text()));
  readonly song = computed(() => parseChordPro(this.conversion().chordPro));
  readonly isNew = computed(() => !this.id());
  readonly canSave = computed(() => !!this.text().trim() && (!this.isNew() || !!this.title().trim()) && !this.saving());

  /** title and artist from the song text, as long as the user has not typed their own */
  private titleTouched = false;
  private artistTouched = false;
  /** a new piece that was created, but whose text could not be saved yet */
  private created?: string;

  constructor() {
    // a session that ran out: log in again now, before anything is typed (the login reloads the page)
    this.auth.getCurrentUser().subscribe({ error: () => undefined });
    const draft = this.takeDraft();
    effect(() => {
      const id = this.id();
      if (id && !draft) this.load(id);
      else if (id) this.piecesApi.getPiece({ pieceId: id }).subscribe((p) => this.piece.set(p));
    });
    inject(DestroyRef).onDestroy(onBeforeLogin(() => this.keepDraft()));
    effect(() => {
      const meta = this.conversion().meta;
      if (!this.titleTouched && meta['title']) this.title.set(meta['title']);
      if (!this.artistTouched && meta['artist']) this.artist.set(meta['artist']);
    });
  }

  private keepDraft(): void {
    if (!this.text().trim()) return;
    const draft: Draft = { path: location.pathname, text: this.text(), title: this.title(), artist: this.artist(), created: this.created };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }

  /** The text typed before the login reloaded the page, if it was on this page. */
  private takeDraft(): Draft | undefined {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return undefined;
    sessionStorage.removeItem(DRAFT_KEY);
    let draft: Draft;
    try {
      draft = JSON.parse(raw) as Draft;
    } catch {
      return undefined;
    }
    if (draft.path !== location.pathname) return undefined;
    this.text.set(draft.text);
    this.title.set(draft.title);
    this.artist.set(draft.artist);
    this.titleTouched = this.artistTouched = true;
    this.created = draft.created;
    this.snack.open($localize`Die Anmeldung war abgelaufen – dein Text ist noch da. Bitte nochmal speichern.`, 'OK', { duration: 8000 });
    return draft;
  }

  private load(id: string): void {
    this.loading.set(true);
    this.piecesApi.getPiece({ pieceId: id }).subscribe((p) => this.piece.set(p));
    this.sheetsApi.getChordSheet({ pieceId: id }).subscribe({
      next: (s) => {
        this.text.set(s.source);
        this.loading.set(false);
      },
      error: () => this.loading.set(false), // no text yet
    });
  }

  setTitle(value: string): void {
    this.titleTouched = true;
    this.title.set(value);
  }

  setArtist(value: string): void {
    this.artistTouched = true;
    this.artist.set(value);
  }

  async openFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 200_000) {
      this.snack.open($localize`Die Datei ist zu groß für ein Lied`, 'OK', { duration: 5000 });
      return;
    }
    this.text.set(await file.text());
    if (!this.titleTouched && !this.conversion().meta['title']) {
      this.title.set(file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim());
    }
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    const { chordPro, meta } = this.conversion();
    try {
      let pieceId: string | undefined = this.id() ?? this.created;
      if (!pieceId) {
        const created = await firstValueFrom(this.piecesApi.createPiece({
          pieceInput: {
            title: this.title().trim(),
            type: PieceType.CHORD_SHEET,
            instruments: [Instrument.GUITAR],
            artists: this.artist().trim() ? [this.artist().trim()] : [],
            key: meta['key']?.trim() || undefined,
            tempo: Number(meta['tempo']) || undefined,
            timeSignature: /^\d{1,2}\/\d{1,2}$/.test(meta['time'] ?? '') ? meta['time'] : undefined,
          },
        }));
        pieceId = created.id;
        this.created = created.id;
      }
      const id: string = pieceId;
      await firstValueFrom(this.sheetsApi.saveChordSheet({ pieceId: id, chordSheetInput: { source: chordPro } }));
      this.snack.open($localize`Gespeichert`, undefined, { duration: 2000 });
      void this.router.navigate(['/pieces', id, 'chords']);
    } catch (e) {
      this.saving.set(false);
      const problem = (e as HttpErrorResponse).error as Problem | undefined;
      this.snack.open($localize`Fehler: ${problem?.detail ?? (e as Error).message}:detail:`,
 'OK', { duration: 8000 });
    }
  }
}
