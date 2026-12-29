import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { SearchLink } from '../api/model/searchLink';
import { EXAMPLE_WORD, PRESET_LINKS, isWebAddress, nameFromUrl, sameLink, withPlaceholder } from './search-links';

const MAX_LINKS = 20;

/** Edits the own search sites (#88). Closes with the new list or nothing. */
@Component({
  selector: 'app-search-links-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatDialogModule, MatButton, MatIconButton, MatIcon, MatFormField, MatLabel, MatInput, MatError],
  template: `
    <h2 mat-dialog-title i18n>Eigene Suchseiten</h2>
    <form mat-dialog-content id="search-links" (ngSubmit)="valid() && ref.close(result())">
      <p class="help" i18n>
        Suche auf der Seite nach <strong>{{ example }}</strong> und kopiere die Adresse aus der Adresszeile hierher –
        das Wort wird zu <code>{{ '{' }}q{{ '}' }}</code>, dem Platz für deine Suchwörter.
        Notenbank öffnet die Seite nur im Browser und lädt dort nichts herunter.
      </p>
      @for (l of links(); track $index; let i = $index) {
        <fieldset class="link">
          <mat-form-field appearance="outline" class="url" subscriptSizing="dynamic">
            <mat-label i18n>Adresse</mat-label>
            <input matInput [name]="'url' + i" required maxlength="500" pattern="[hH][tT][tT][pP][sS]?://\\S+" inputmode="url" autocomplete="off"
                   [ngModel]="l.url" (ngModelChange)="set(i, { url: $event })" (blur)="tidy(i)"
                   placeholder="https://www.example.org/search?q={q}" />
            <mat-error i18n>Eine Adresse mit https:// am Anfang, ohne Leerzeichen</mat-error>
          </mat-form-field>
          <mat-form-field appearance="outline" class="name" subscriptSizing="dynamic">
            <mat-label i18n>Name</mat-label>
            <input matInput [name]="'name' + i" required maxlength="60" [ngModel]="l.name" (ngModelChange)="set(i, { name: $event })" />
          </mat-form-field>
          <button mat-icon-button type="button" (click)="remove(i)" [attr.aria-label]="removeLabel(l.name)">
            <mat-icon>delete</mat-icon>
          </button>
        </fieldset>
      }
      @if (links().length < max) {
        <button mat-stroked-button type="button" class="add" (click)="add()"><mat-icon>add</mat-icon> <ng-container i18n>Suchseite hinzufügen</ng-container></button>
        @if (presets().length) {
          <div class="presets" role="group" i18n-aria-label aria-label="Vorschläge">
            <span class="presets-label" i18n>Vorschläge:</span>
            @for (p of presets(); track p.url) {
              <button mat-stroked-button type="button" (click)="addPreset(p)" [attr.aria-label]="presetLabel(p.name)">
                <mat-icon>add</mat-icon> {{ p.name }} <small class="hint">{{ p.hint }}</small>
              </button>
            }
          </div>
        }
      }
    </form>
    <div mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close i18n>Abbrechen</button>
      <button mat-flat-button type="submit" form="search-links" [disabled]="!valid()" i18n>Speichern</button>
    </div>
  `,
  styles: `
    form { display: flex; flex-direction: column; gap: 12px; width: min(640px, 86vw); padding-top: 4px; }
    .help { margin: 0; color: var(--mat-sys-on-surface-variant); }
    code { font-weight: 600; }
    .link { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; border: 0; margin: 0; padding: 0 0 12px;
            border-bottom: 1px solid var(--mat-sys-outline-variant); }
    .url { flex: 1 1 100%; }
    .name { flex: 1; }
    .add { align-self: flex-start; min-height: 48px; }
    .presets { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; button { min-height: 48px; } }
    .presets-label { color: var(--mat-sys-on-surface-variant); }
    .hint { margin-left: 6px; color: var(--mat-sys-on-surface-variant); }
  `,
})
export class SearchLinksDialog {
  readonly ref = inject(MatDialogRef<SearchLinksDialog, SearchLink[]>);
  protected readonly links = signal<SearchLink[]>(
    (inject<SearchLink[]>(MAT_DIALOG_DATA) ?? []).map((l) => ({ ...l })));
  protected readonly example = EXAMPLE_WORD;
  protected readonly max = MAX_LINKS;
  /** the ready-made sites not in the list yet */
  protected readonly presets = computed(() => PRESET_LINKS.filter((p) => !this.links().some((l) => sameLink(l, p))));

  constructor() {
    if (!this.links().length) this.add();
  }

  protected set(i: number, patch: Partial<SearchLink>): void {
    this.links.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  /** After pasting: the example word becomes {q}, an empty name comes from the site. */
  protected tidy(i: number): void {
    const l = this.links()[i];
    const url = withPlaceholder(l.url);
    this.set(i, { url, name: l.name.trim() || nameFromUrl(url) });
  }

  /** Adds a ready-made site, in place of a still empty row. */
  protected addPreset(p: SearchLink): void {
    const link = { name: p.name, url: p.url };
    this.links.update((ls) => [...ls.filter((l) => l.url.trim() || l.name.trim()), link]);
  }

  protected presetLabel(name: string): string {
    return $localize`${name}:name: hinzufügen`;
  }

  protected add(): void {
    this.links.update((ls) => [...ls, { name: '', url: '' }]);
  }

  protected remove(i: number): void {
    this.links.update((ls) => ls.filter((_, j) => j !== i));
  }

  protected removeLabel(name: string): string {
    return name.trim() ? $localize`${name.trim()}:name: entfernen` : $localize`Suchseite entfernen`;
  }

  /** Rows left completely empty are dropped; everything else must be filled in correctly. */
  protected result(): SearchLink[] {
    return this.links().filter((l) => l.url.trim() || l.name.trim())
      .map((l) => ({ name: l.name.trim(), url: withPlaceholder(l.url) }));
  }

  protected valid(): boolean {
    return this.result().every((l) => l.name && isWebAddress(l.url));
  }
}
