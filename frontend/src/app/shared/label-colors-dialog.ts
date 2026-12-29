import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AuroraColor } from '../api/model/auroraColor';
import { LabelColor, LabelColorKindEnum } from '../api/model/labelColor';
import { AURORA, colourIndex, colourOf, withColour } from './label-colors';

export interface LabelColorsData {
  genres: string[];
  tags: string[];
  colours: LabelColor[];
}

interface Row { kind: LabelColorKindEnum; name: string; colour: AuroraColor | undefined }

/** Gives genres and tags an Aurora colour. Closes with the new list or nothing. */
@Component({
  selector: 'app-label-colors-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButton, MatIcon, MatFormField, MatLabel, MatInput],
  template: `
    <h2 mat-dialog-title i18n>Farben für Genres &amp; Tags</h2>
    <div mat-dialog-content class="content">
      <p class="help" i18n>Stücke mit einem gefärbten Genre oder Tag bekommen links einen Balken in dieser Farbe.</p>
      @if (total() > 8) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="filter">
          <mat-icon matPrefix>search</mat-icon>
          <mat-label i18n>Genre oder Tag suchen</mat-label>
          <input matInput type="search" autocomplete="off" [value]="query()" (input)="query.set($any($event.target).value)" />
        </mat-form-field>
      }
      @for (group of groups(); track group.kind) {
        @if (group.rows.length) {
          <h3>{{ group.title }}</h3>
          @for (r of group.rows; track r.kind + r.name) {
            <div class="row">
              <span class="name">{{ r.name }}</span>
              <div class="swatches" role="radiogroup" [attr.aria-label]="colourOfLabel(r.name)">
                <button type="button" class="swatch none" role="radio" [attr.aria-checked]="!r.colour"
                        [attr.aria-label]="noColourLabel(r.name)" [title]="noColour" (click)="set(r, null)">
                  <mat-icon>block</mat-icon>
                </button>
                @for (a of aurora; track a.color) {
                  <button type="button" class="swatch" role="radio" [attr.aria-checked]="r.colour === a.color"
                          [attr.aria-label]="a.name + ': ' + r.name" [title]="a.name" (click)="set(r, a.color)">
                    <span [style.background]="a.css"></span>
                  </button>
                }
              </div>
            </div>
          }
        }
      }
      @if (!total()) {
        <p class="help" i18n>Noch keine Genres oder Tags. Du kannst sie bei einem Stück eintragen oder mit „Bearbeiten“ für mehrere auf einmal.</p>
      }
    </div>
    <div mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close i18n>Abbrechen</button>
      <button mat-flat-button type="button" [mat-dialog-close]="colours()" i18n>Speichern</button>
    </div>
  `,
  styles: `
    .content { width: min(560px, 86vw); }
    .help { margin: 0 0 8px; color: var(--mat-sys-on-surface-variant); }
    .filter { width: 100%; margin: 4px 0 8px; }
    h3 { margin: 16px 0 4px; font: var(--mat-sys-title-small); color: var(--mat-sys-on-surface-variant); }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; padding: 2px 0;
           border-bottom: 1px solid var(--mat-sys-outline-variant); }
    .name { flex: 1 1 140px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--mat-sys-body-large); }
    .swatches { display: flex; flex: none; }
    .swatch { display: grid; place-items: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 8px;
              background: none; cursor: pointer; color: var(--mat-sys-on-surface-variant);
      span { width: 28px; height: 28px; border-radius: 6px; }
      &[aria-checked=true] { background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container);
        span { box-shadow: 0 0 0 2px var(--mat-sys-surface), 0 0 0 4px var(--mat-sys-on-surface); } }
      &:focus-visible { outline: 2px solid var(--mat-sys-primary); outline-offset: -2px; } }
  `,
})
export class LabelColorsDialog {
  private readonly data = inject<LabelColorsData>(MAT_DIALOG_DATA);
  readonly aurora = AURORA;
  readonly noColour = $localize`Keine Farbe`;
  readonly noColourLabel = (name: string) => $localize`Keine Farbe: ${name}:name:`;
  readonly colourOfLabel = (name: string) => $localize`Farbe von ${name}:name:`;
  readonly query = signal('');
  readonly colours = signal<LabelColor[]>([...this.data.colours]);

  /** every genre and tag of the library, and those coloured earlier that no piece has any more */
  private readonly names = computed(() => {
    const coloured = (kind: LabelColorKindEnum) => this.data.colours.filter((c) => c.kind === kind).map((c) => c.name);
    const unique = (list: string[]) => [...new Map(list.map((n) => [n.toLowerCase(), n])).values()]
      .sort((a, b) => a.localeCompare(b));
    return {
      genres: unique([...this.data.genres, ...coloured(LabelColorKindEnum.GENRE)]),
      tags: unique([...this.data.tags, ...coloured(LabelColorKindEnum.TAG)]),
    };
  });
  readonly total = computed(() => this.names().genres.length + this.names().tags.length);

  readonly groups = computed(() => {
    const index = colourIndex(this.colours());
    const q = this.query().trim().toLowerCase();
    const rows = (kind: LabelColorKindEnum, names: string[]): Row[] => names
      .filter((n) => !q || n.toLowerCase().includes(q))
      .map((name) => ({ kind, name, colour: colourOf(index, kind, name) }));
    return [
      { kind: LabelColorKindEnum.GENRE, title: $localize`Genres`, rows: rows(LabelColorKindEnum.GENRE, this.names().genres) },
      { kind: LabelColorKindEnum.TAG, title: $localize`Tags`, rows: rows(LabelColorKindEnum.TAG, this.names().tags) },
    ];
  });

  set(r: Row, colour: AuroraColor | null): void {
    this.colours.update((list) => withColour(list, r.kind, r.name, colour));
  }
}
