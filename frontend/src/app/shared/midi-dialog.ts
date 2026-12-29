import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatOption, MatSelect } from '@angular/material/select';
import { MidiInput, MidiMessage, MidiTurnKeys, noteName, triggerLabel } from './midi';

/** Settings of the MIDI piano (#98) and the pedal or key that turns pages (#99). */
@Component({
  selector: 'app-midi-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButton, MatIconButton, MatIcon, MatFormField, MatLabel, MatSelect, MatOption],
  template: `
    <h2 mat-dialog-title i18n>MIDI-Klavier</h2>
    <div mat-dialog-content class="content">
      @switch (midi.state()) {
        @case ('unsupported') {
          <p class="note warn" i18n>Dieser Browser kann kein MIDI. Chrome auf Android, Windows, macOS und Linux kann es.</p>
        }
        @case ('denied') {
          <p class="note warn" i18n>MIDI wurde nicht erlaubt. Erlaube es in den Einstellungen des Browsers für diese Seite und versuch es noch einmal.</p>
          <button mat-flat-button (click)="midi.enable()"><mat-icon>piano</mat-icon> <ng-container i18n>MIDI einschalten</ng-container></button>
        }
        @case ('ready') {
          <div class="row">
            <span class="status"><mat-icon>check_circle</mat-icon> <ng-container i18n>MIDI ist eingeschaltet</ng-container></span>
            <button mat-button (click)="midi.disable()" i18n>Ausschalten</button>
          </div>
          @if (midi.inputs().length) {
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="wide">
              <mat-label i18n>Instrument</mat-label>
              <mat-select [value]="midi.selected()" (valueChange)="midi.choose($event)">
                <mat-option [value]="null" i18n>Alle angeschlossenen</mat-option>
                @for (i of midi.inputs(); track i.id) { <mat-option [value]="i.id">{{ i.name }}</mat-option> }
              </mat-select>
            </mat-form-field>
          } @else {
            <p class="note" i18n>Noch kein Instrument gefunden. Schließ das Klavier mit USB an, oder koppel es per Bluetooth (unter Android z. B. mit einer „BLE MIDI“-App) – es erscheint dann hier.</p>
          }
          <p class="last" aria-live="polite">
            <ng-container i18n>Zuletzt empfangen:</ng-container> <strong>{{ lastLabel() }}</strong>
          </p>

          <h3 i18n>Umblättern mit dem Klavier</h3>
          <p class="note" i18n>Tritt ein Pedal (z. B. das linke Leisepedal) oder drück eine Taste, die du beim Spielen nicht brauchst.</p>
          @for (a of actions; track a.action) {
            <div class="row turn">
              <span class="what">{{ a.label }}</span>
              @if (midi.learning() === a.action) {
                <strong class="waiting" role="status" i18n>Pedal treten oder Taste drücken …</strong>
                <button mat-button (click)="midi.learning.set(null)" i18n>Abbrechen</button>
              } @else {
                <span class="value">{{ triggerLabel(midi.turnKeys()[a.action]) }}</span>
                <button mat-stroked-button (click)="midi.learning.set(a.action)" i18n>Festlegen</button>
                @if (midi.turnKeys()[a.action]) {
                  <button mat-icon-button (click)="midi.setTurnKey(a.action, null)" [attr.aria-label]="a.clear"><mat-icon>close</mat-icon></button>
                }
              }
            </div>
          }
        }
        @default {
          <p class="note" i18n>Schließ ein Digitalpiano oder Keyboard per USB oder Bluetooth an: Notenbank blättert dann mit einem Pedal um, folgt deinem Spiel in MusicXML-Noten und zeigt bei Akkordblättern, welchen Akkord du greifst. Die Töne bleiben auf diesem Gerät.</p>
          <button mat-flat-button (click)="midi.enable()" [disabled]="midi.state() === 'asking'">
            <mat-icon>piano</mat-icon> <ng-container i18n>MIDI einschalten</ng-container>
          </button>
        }
      }
    </div>
    <div mat-dialog-actions align="end">
      <button mat-flat-button mat-dialog-close i18n>Fertig</button>
    </div>
  `,
  styles: `
    .content { width: min(520px, 86vw); display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
    .note { margin: 0; color: var(--mat-sys-on-surface-variant); }
    .warn { color: var(--mat-sys-error); }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%; }
    .status { display: inline-flex; align-items: center; gap: 6px; flex: 1; mat-icon { color: var(--nb-good); } }
    .wide { width: 100%; }
    .last { margin: 0; }
    h3 { margin: 8px 0 0; font: var(--mat-sys-title-small); }
    .turn { min-height: 48px; .what { width: 110px; font-weight: 500; } .value, .waiting { flex: 1; } }
    .waiting { color: var(--mat-sys-primary); }
    button { min-height: 48px; }
  `,
})
export class MidiDialog {
  readonly midi = inject(MidiInput);
  readonly triggerLabel = triggerLabel;
  readonly actions: { action: keyof MidiTurnKeys; label: string; clear: string }[] = [
    { action: 'next', label: $localize`Weiter`, clear: $localize`Weiter nicht mehr mit dem Klavier` },
    { action: 'prev', label: $localize`Zurück`, clear: $localize`Zurück nicht mehr mit dem Klavier` },
  ];
  readonly lastLabel = computed(() => describe(this.midi.last()));

  constructor() {
    // leaving the dialog ends waiting for a pedal
    inject(DestroyRef).onDestroy(() => this.midi.learning.set(null));
  }
}

function describe(m: MidiMessage | null): string {
  if (!m) return '–';
  if (m.type === 'noteon') return $localize`Taste ${noteName(m.note)}:note: gedrückt`;
  if (m.type === 'noteoff') return $localize`Taste ${noteName(m.note)}:note: losgelassen`;
  return triggerLabel({ kind: 'cc', number: m.controller }) + ` (${m.value})`;
}
