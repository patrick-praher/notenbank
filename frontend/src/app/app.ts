import { Component, computed, inject, Injector, signal } from '@angular/core';
import { Band } from './shared/band';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { filter, firstValueFrom, take } from 'rxjs';
import { OfflineStore } from './shared/offline';
import { MatDialog } from '@angular/material/dialog';
import { Auth } from './auth/auth';
import { AppUpdate } from './shared/app-update';
import { currentLanguage, Language, LANGUAGES, switchLanguage } from './shared/language';
import { Palette, readPalette, readTheme, savePalette, saveTheme, Theme } from './shared/theme';
import { Preferences } from './shared/view-settings';
import { MidiInput } from './shared/midi';
import { FacetsService } from './api/api/facets.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatToolbarModule, MatIconModule, MatButtonModule, MatMenuModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly auth = inject(Auth);
  /** started here: sends what waited offline and refreshes the offline copies (#28) */
  readonly offline = inject(OfflineStore);
  readonly offlineHint = () => $localize`Ohne Internet: offline verfügbare Stücke und Setlists gehen weiter, Änderungen der Ansicht werden später übertragen.`;
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  readonly languages = LANGUAGES;
  readonly language = currentLanguage();
  readonly themes: readonly { code: Theme; label: string; icon: string }[] = [
    { code: 'system', label: $localize`Wie das Gerät`, icon: 'brightness_auto' },
    { code: 'light', label: $localize`Hell`, icon: 'light_mode' },
    { code: 'dark', label: $localize`Dunkel`, icon: 'dark_mode' },
  ];
  readonly theme = signal<Theme>(readTheme());
  readonly palettes: readonly { code: Palette; label: string }[] = [
    { code: 'nord', label: $localize`Nord – ruhig` },
    { code: 'aurora', label: $localize`Nord Aurora – bunt` },
  ];
  readonly palette = signal<Palette>(readPalette());

  constructor() {
    inject(AppUpdate).start();
    // load the user once the first route is known – but not on the logout page,
    // where an API call would immediately log in again via the SSO session
    inject(Router).events.pipe(filter((e) => e instanceof NavigationEnd), take(1)).subscribe((e) => {
      if (!e.urlAfterRedirects.startsWith('/logged-out')) void this.loadUser();
    });
  }

  private async loadUser(): Promise<void> {
    const user = await this.auth.load();
    if (user.authEnabled && user.unclaimedPieces > 0) {
      this.snack.open($localize`${user.unclaimedPieces}:count: Stücke von vor der Anmeldung übernehmen?`, $localize`Übernehmen`, { duration: 15000 })
        .onAction().subscribe(async () => {
          const n = await this.auth.claimLocalData();
          this.snack.open($localize`${n}:count: Stücke übernommen – Seite wird neu geladen`, undefined, { duration: 2000 });
          setTimeout(() => window.location.reload(), 1500);
        });
    }
  }

  setTheme(theme: Theme): void {
    saveTheme(theme);
    this.theme.set(theme);
  }

  setPalette(palette: Palette): void {
    savePalette(palette);
    this.palette.set(palette);
  }

  setLanguage(lang: Language): void {
    switchLanguage(lang);
  }

  /** loaded when first used: keeps the pitch detection out of the start bundle */
  readonly band = inject(Band);
  readonly bandLabel = computed(() => (this.band.active() ? $localize`Band-Modus: ${this.band.code()}:code:` : $localize`Band-Modus`));

  async openBand(): Promise<void> {
    const { BandDialog } = await import('./band/band-dialog');
    this.dialog.open(BandDialog, { autoFocus: false, width: 'min(420px, 95vw)' });
  }

  private readonly prefs = inject(Preferences);
  private readonly facets = inject(FacetsService);

  /** Gives genres and tags an Aurora colour, shown as a bar beside the pieces */
  async openLabelColours(): Promise<void> {
    const [{ LabelColorsDialog }, facets] = await Promise.all([
      import('./shared/label-colors-dialog'),
      firstValueFrom(this.facets.getFacets()).catch(() => undefined),
    ]);
    const data = {
      genres: facets?.genres.map((f) => f.value) ?? [],
      tags: facets?.tags.map((f) => f.value) ?? [],
      colours: this.prefs.value().labelColors,
    };
    const colours = await firstValueFrom(this.dialog.open(LabelColorsDialog, { data, autoFocus: false }).afterClosed());
    if (colours) this.prefs.update({ labelColors: colours });
  }

  /** the piano is read on this device (#98); started here so pedals work on every page */
  readonly midi = inject(MidiInput);

  async openMidi(): Promise<void> {
    const { MidiDialog } = await import('./shared/midi-dialog');
    this.dialog.open(MidiDialog, { autoFocus: false });
  }

  async openTuner(): Promise<void> {
    const { TunerDialog } = await import('./shared/tuner');
    this.dialog.open(TunerDialog, { autoFocus: false });
  }

  readonly restoring = signal(false);

  /** Adds the content of a backup ZIP (#29); pieces already there are skipped. */
  async restore(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.restoring.set(true);
    const busy = this.snack.open($localize`Sicherung wird eingespielt …`);
    try {
      const { LibraryService } = await import('./api/api/library.service');
      const r = await firstValueFrom(this.injector.get(LibraryService).importLibrary({ file }));
      busy.dismiss();
      const parts = [
        $localize`Stücke hinzugefügt: ${r.pieces}:count:`,
        r.skippedPieces ? $localize`schon vorhanden: ${r.skippedPieces}:count:` : '',
        r.setlists ? $localize`Setlists: ${r.setlists}:count:` : '',
        r.warnings.length ? $localize`Hinweise: ${r.warnings.length}:count: (siehe Konsole)` : '',
      ].filter(Boolean);
      r.warnings.forEach((w) => console.warn(w));
      this.snack.open(parts.join(' · '), $localize`Neu laden`, { duration: 15000 }).onAction().subscribe(() => window.location.reload());
    } catch (e) {
      busy.dismiss();
      const detail = (e as { error?: { detail?: string } }).error?.detail;
      this.snack.open($localize`Sicherung konnte nicht eingespielt werden` + (detail ? `: ${detail}` : ''), 'OK', { duration: 10000 });
    } finally {
      this.restoring.set(false);
    }
  }

  /** Who sees or edits all of the user's pieces (#34); loaded on demand */
  async shareLibrary(): Promise<void> {
    const { ShareDialog } = await import('./shared/share-dialog');
    const saved = await firstValueFrom(this.dialog.open(ShareDialog, { data: { kind: 'library' }, maxWidth: '95vw' }).afterClosed());
    if (saved) this.snack.open($localize`Freigabe gespeichert`, undefined, { duration: 3000 });
  }

  logout(): void {
    void this.auth.logout();
  }
}
