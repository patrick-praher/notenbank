import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MidiInput, noteName } from '../shared/midi';
import { PianoVoicing } from './chord-notes';
import { HeldChord, identifyChord } from './identify';
import { PianoDiagram } from './piano-diagram';

/** how long the chord stays after the keys are let go, to look at it */
const LINGER_MS = 2500;

/**
 * The chord held on the MIDI piano (#101), on the chord sheet: its name, the keys and whether
 * the song has it.
 */
@Component({
  selector: 'app-held-chord',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PianoDiagram, MatIcon],
  template: `
    @if (shown(); as s) {
      <div class="card" [class.in-song]="s.chord.inSong" role="status" aria-live="polite">
        <div class="head">
          <span class="label" i18n>Gespielt</span>
          <strong class="name">{{ s.chord.name }}</strong>
          @if (s.chord.inSong) {
            <span class="badge"><mat-icon>check</mat-icon> <ng-container i18n>im Lied</ng-container></span>
          } @else {
            <span class="badge other" i18n>nicht im Lied</span>
          }
        </div>
        <app-piano-diagram [voicing]="s.voicing" [name]="s.chord.name" />
      </div>
    }
  `,
  styles: `
    :host { position: absolute; left: 8px; bottom: 8px; z-index: 2; pointer-events: none; }
    .card { background: var(--mat-sys-surface-container-high); color: var(--mat-sys-on-surface); border-radius: 12px;
            padding: 8px 12px; box-shadow: var(--mat-sys-level2); border-left: 6px solid var(--mat-sys-outline);
            display: flex; flex-direction: column; gap: 4px; width: 200px; }
    .card.in-song { border-left-color: var(--nb-good); }
    .head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .label { font: var(--mat-sys-label-small); color: var(--mat-sys-on-surface-variant); }
    .name { font: var(--mat-sys-headline-small); }
    .badge { display: inline-flex; align-items: center; gap: 2px; font: var(--mat-sys-label-medium); color: var(--nb-good);
             mat-icon { font-size: 18px; width: 18px; height: 18px; } }
    .badge.other { color: var(--mat-sys-on-surface-variant); }
  `,
})
export class HeldChordCard {
  private readonly midi = inject(MidiInput);
  /** the song's chords as they sound (transposed) */
  readonly songChords = input<readonly string[]>([]);
  /** spell with flats (the song is in a flat key) */
  readonly flats = input(false);

  private readonly current = computed(() => {
    const held = this.midi.held();
    const chord = identifyChord(held, this.songChords(), this.flats());
    return chord ? { chord, voicing: voicingOf([...held]) } : null;
  });
  readonly shown = signal<{ chord: HeldChord; voicing: PianoVoicing } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const now = this.current();
      if (now) {
        clearTimeout(this.timer);
        this.shown.set(now);
      } else if (!this.midi.held().size) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.shown.set(null), LINGER_MS);
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }
}

/** The held keys on a keyboard from the C below the lowest one (two or three octaves). */
export function voicingOf(notes: number[]): PianoVoicing {
  const sorted = [...notes].sort((a, b) => a - b);
  const base = sorted[0] - (sorted[0] % 12);
  const keys: number[] = [];
  for (const n of sorted) {
    let k = n - base;
    while (k >= 36) k -= 12; // very wide: fold the top down
    if (!keys.includes(k)) keys.push(k);
  }
  return { keys, names: sorted.map(noteName), inversions: 1, octaves: Math.max(...keys) < 24 ? 2 : 3 };
}
