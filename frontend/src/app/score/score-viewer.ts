import { Component, DestroyRef, ElementRef, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { Piece, PiecesService } from '../api';
import { transposeKey } from '../chords/chord';
import { AddToSetlist } from '../setlists/add-to-setlist';
import { SetlistBar } from '../setlists/setlist-bar';
import { SetlistPlay } from '../setlists/setlist-play';
import { loadBytes } from '../shared/offline';
import { fileUrl } from '../shared/urls';
import { DEFAULT_PIECE_VIEW, PieceView, PieceViewStore, samePieceView } from '../shared/view-settings';
import { MIDI_OFFSET, playNote, schedule, ScoreEvent, soundingNotes, wholeNoteSeconds } from './score-player';

const ZOOMS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
const SPEEDS = [0.5, 0.75, 1, 1.25];

/**
 * MusicXML scores (#33): engraved in the browser by OpenSheetMusicDisplay, so they reflow to the
 * screen, transpose like chord sheets and can be played back.
 */
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MidiInput } from '../shared/midi';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Hand, ScoreFollower, stepOfBar, stepsFor } from './follow';
import { MatMenuModule } from '@angular/material/menu';

@Component({
  selector: 'app-score-viewer',
  imports: [RouterLink, MatMenuModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule, SetlistBar, AddToSetlist],
  templateUrl: './score-viewer.html',
  styleUrl: './score-viewer.scss',
  host: { '(document:keydown)': 'onKey($event)', '(window:resize)': 'onResize()', '(click)': 'onScoreTap($event)' },
})
export class ScoreViewer {
  private readonly api = inject(PiecesService);
  private readonly store = inject(PieceViewStore);
  readonly play = inject(SetlistPlay);
  private readonly midi = inject(MidiInput);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly midiTurns = this.midi.turns.pipe(takeUntilDestroyed()).subscribe((a) => this.pedal(a));
  private readonly midiNotes = this.midi.messages.pipe(takeUntilDestroyed())
    .subscribe((m) => { if (m.type === 'noteon') this.onPlayed(m.note); });

  readonly id = input.required<string>();
  readonly setlist = input<string>();
  readonly entry = input<string>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('score');
  readonly piece = signal<Piece | null>(null);
  readonly view = signal<PieceView>(DEFAULT_PIECE_VIEW);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly playing = signal(false);
  readonly speed = signal(1);
  readonly speeds = SPEEDS;
  readonly zoom = computed(() => this.view().fontSize ?? 1);
  readonly soundingKey = computed(() => {
    const key = this.piece()?.key;
    return key ? transposeKey(key, this.view().transpose) : null;
  });
  readonly toSetlist = $localize`Zur Setlist`;
  readonly toPiece = $localize`Zum Stück`;
  readonly playLabel = $localize`Abspielen`;
  /** the cursor follows what is played on the MIDI piano (#100) */
  readonly following = signal(false);
  /** a moment of red around the score after a wrong note */
  readonly wrongNote = signal(false);
  readonly followLabel = $localize`Mitspielen mit dem MIDI-Klavier`;
  /** the hand to follow, remembered on this device */
  readonly hand = signal<Hand>(readHand());
  readonly hands: { hand: Hand; label: string }[] = [
    { hand: 'both', label: $localize`Beide Hände` },
    { hand: 'right', label: $localize`Rechte Hand` },
    { hand: 'left', label: $localize`Linke Hand` },
  ];
  private follower?: ScoreFollower;
  /** the bar of each cursor step, to start at a tapped bar */
  private stepBars: number[] = [];
  private lib?: Osmd;
  private cursorAt = 0;
  private wrongTimer?: ReturnType<typeof setTimeout>;
  readonly stopLabel = $localize`Anhalten`;

  private osmd?: OpenSheetMusicDisplay;
  private loaded?: { id: string; view: PieceView };
  private audio?: AudioContext;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private resizeTimer?: ReturnType<typeof setTimeout>;
  private wakeLock?: WakeLockSentinel;

  constructor() {
    effect(() => void this.load(this.id()));
    effect(() => {
      const setlist = this.setlist();
      const entry = this.entry();
      untracked(() => void this.play.sync(setlist, entry));
    });
    // save what the user changes – not what was just loaded
    effect(() => {
      const view = this.view();
      const loaded = this.loaded;
      if (!loaded || samePieceView(view, loaded.view)) return;
      loaded.view = view;
      this.store.save(loaded.id, view);
    });
    void this.requestWakeLock();
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      void this.audio?.close();
      clearTimeout(this.resizeTimer);
      if (this.loaded) this.store.flush(this.loaded.id);
      this.osmd?.clear();
      void this.wakeLock?.release().catch(() => undefined);
    });
  }

  private async load(id: string): Promise<void> {
    this.stop();
    if (this.loaded) this.store.flush(this.loaded.id);
    this.loaded = undefined;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [piece, view, lib] = await Promise.all([
        firstValueFrom(this.api.getPiece({ pieceId: id })), this.store.load(id), loadOsmd(),
      ]);
      const file = piece.files.find((f) => f.mimeType.includes('musicxml'));
      if (!file) throw new Error('no MusicXML');
      this.piece.set(piece);
      this.api.recordPlayed({ pieceId: id }).subscribe({ error: () => undefined });
      const bytes = await loadBytes(fileUrl(piece.id, file.id));
      this.osmd?.clear();
      this.lib = lib;
      this.osmd = new lib.OpenSheetMusicDisplay(this.host().nativeElement, {
        autoResize: false, backend: 'svg', drawTitle: true, followCursor: true, disableCursor: false,
      });
      await this.osmd.load(new Blob([bytes]));
      this.osmd.TransposeCalculator = new lib.TransposeCalculator();
      this.view.set(view);
      this.loaded = { id, view };
      this.render();
    } catch (e) {
      console.error(e);
      this.error.set($localize`Die Noten konnten nicht dargestellt werden.`);
    } finally {
      this.loading.set(false);
    }
  }

  /** Engraves the score for the current transposition, zoom and width. */
  private render(): void {
    const osmd = this.osmd;
    if (!osmd?.Sheet) return;
    osmd.Sheet.Transpose = this.view().transpose;
    osmd.zoom = this.zoom();
    osmd.updateGraphic();
    osmd.render();
    osmd.cursor.reset();
    osmd.cursor.hide();
  }

  transpose(delta: number): void {
    this.stop();
    this.view.update((v) => ({ ...v, transpose: ((v.transpose + delta + 17) % 12) - 5 }));
    this.render();
  }

  resetTranspose(): void {
    this.stop();
    this.view.update((v) => ({ ...v, transpose: 0 }));
    this.render();
  }

  zoomBy(step: number): void {
    const i = ZOOMS.findIndex((z) => z >= this.zoom() - 0.001);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 3 : i) + step))];
    this.view.update((v) => ({ ...v, fontSize: next === 1 ? null : next }));
    this.stop();
    this.render();
  }

  zoomLabel(): string {
    return `${Math.round(this.zoom() * 100)} %`;
  }

  setSpeed(s: number): void {
    const wasPlaying = this.playing();
    this.stop();
    this.speed.set(s);
    if (wasPlaying) this.togglePlay();
  }

  signed(n: number): string {
    return n > 0 ? `+${n}` : `${n}`;
  }

  // ---- playback --------------------------------------------------------------------

  togglePlay(): void {
    if (this.playing()) {
      this.stop();
      return;
    }
    const osmd = this.osmd;
    if (!osmd?.Sheet) return;
    const events = this.events();
    if (!events.length) return;
    this.audio ??= new AudioContext();
    void this.audio.resume();
    const bpm = this.piece()?.tempo ?? osmd.Sheet.DefaultStartTempoInBpm ?? 100;
    const whole = wholeNoteSeconds(bpm || 100, this.speed());
    const times = schedule(events, 0, whole);
    const ctx = this.audio;
    const out = ctx.createGain();
    out.gain.value = 0.25;
    out.connect(ctx.destination);
    const start = ctx.currentTime + 0.1;
    events.forEach((e, i) => {
      const volume = 1 / Math.max(1, Math.sqrt(e.notes.length));
      for (const n of e.notes) playNote(ctx, out, n.midi, start + times[i], n.length * whole * 0.95, volume);
    });
    this.playing.set(true);
    osmd.cursor.reset();
    osmd.cursor.show();
    // the cursor follows the music; each event is one cursor step
    events.forEach((_, i) => {
      if (i === 0) return;
      this.timers.push(setTimeout(() => osmd.cursor.next(), (0.1 + times[i]) * 1000));
    });
    const last = events[events.length - 1];
    const end = times[times.length - 1] + Math.max(...last.notes.map((n) => n.length), 0.25) * whole;
    this.timers.push(setTimeout(() => this.stop(out), (0.1 + end) * 1000 + 300));
    this.currentOut = out;
  }

  private currentOut?: GainNode;

  // ---- following the MIDI piano (#100) ------------------------------------------------

  /** Starts following one hand (from the beginning); without a connected piano its settings open. */
  async follow(hand: Hand): Promise<void> {
    this.hand.set(hand);
    try { localStorage.setItem(HAND_KEY, hand); } catch { /* only for this visit */ }
    if (this.midi.state() !== 'ready') {
      const { MidiDialog } = await import('../shared/midi-dialog');
      this.dialog.open(MidiDialog, { autoFocus: false });
      return;
    }
    const osmd = this.osmd;
    if (!osmd?.Sheet) return;
    this.stop();
    const events = this.events();
    const steps = stepsFor(events, hand);
    if (!steps.some((s) => s.notes.length)) {
      this.snack.open($localize`In diesen Noten gibt es nichts für diese Hand.`, undefined, { duration: 4000 });
      return;
    }
    this.follower = new ScoreFollower(steps);
    this.stepBars = events.map((e) => e.measure ?? -1);
    osmd.cursor.reset();
    osmd.cursor.show();
    this.cursorAt = 0;
    this.moveCursor(this.follower.index);
    this.following.set(true);
  }

  private onPlayed(note: number): void {
    const follower = this.follower;
    if (!this.following() || !follower) return;
    const r = follower.play(note);
    if (r.wrong) {
      this.wrongNote.set(true);
      clearTimeout(this.wrongTimer);
      this.wrongTimer = setTimeout(() => this.wrongNote.set(false), 350);
    }
    if (r.finished) {
      this.stop();
      this.snack.open($localize`Bis zum Ende gespielt – schön!`, undefined, { duration: 3000 });
      return;
    }
    if (r.moved) this.moveCursor(r.index);
  }

  /**
   * While following: a tap on a bar starts there (its first note for the chosen hand). Keyboard
   * and screen reader: "Ab Takt …" in the menu.
   */
  onScoreTap(e: MouseEvent): void {
    const osmd = this.osmd;
    const lib = this.lib;
    if (!this.following() || !osmd?.GraphicSheet || !lib) return;
    if (!(e.target instanceof Node) || !this.host().nativeElement.contains(e.target)) return;
    const sheet = osmd.GraphicSheet;
    const at = sheet.svgToOsmd(sheet.domToSvg(new lib.PointF2D(e.clientX, e.clientY)));
    const measure = sheet.GetNearestStaffEntry(at)?.parentMeasure?.parentSourceMeasure;
    if (measure) this.startAtBar(osmd.Sheet.SourceMeasures.indexOf(measure));
  }

  readonly lastBar = signal(0);
  private readonly barDialog = viewChild.required<TemplateRef<unknown>>('barDialog');
  private barRef?: MatDialogRef<unknown>;

  askBar(): void {
    const measures = this.osmd?.Sheet?.SourceMeasures ?? [];
    this.lastBar.set(measures.at(-1)?.getPrintedMeasureNumber() ?? 0);
    this.barRef = this.dialog.open(this.barDialog(), { width: 'min(320px, 90vw)' });
  }

  /** The bar with this printed number (from the dialog). */
  startAtPrinted(printed: number): void {
    const measures = this.osmd?.Sheet?.SourceMeasures ?? [];
    const index = measures.findIndex((m) => m.getPrintedMeasureNumber() === printed);
    if (index < 0) return;
    this.barRef?.close();
    this.startAtBar(index);
  }

  /** Puts the cursor at a bar (source measure index) and follows from there. */
  private startAtBar(index: number): void {
    const follower = this.follower;
    const measure = this.osmd?.Sheet?.SourceMeasures[index];
    const step = follower && measure ? stepOfBar(this.stepBars, index, follower.index) : -1;
    if (step < 0) return;
    this.moveCursor(follower!.startAt(step));
    this.snack.open($localize`Weiter ab Takt ${measure!.getPrintedMeasureNumber()}:bar:`, undefined, { duration: 1500 });
  }

  /** Moves the cursor to a step (back when a passage is played again); OSMD scrolls it into view. */
  private moveCursor(step: number): void {
    const cursor = this.osmd?.cursor;
    if (!cursor) return;
    if (step < this.cursorAt) {
      cursor.reset();
      this.cursorAt = 0;
    }
    while (this.cursorAt < step && !cursor.Iterator.EndReached) {
      cursor.next();
      this.cursorAt++;
    }
    this.coverGraces();
  }

  /**
   * Grace notes are played with the note after them (same step, optional): OSMD's cursor only
   * covers the main note, so it is widened to the left over the small notes. Only the box changes.
   */
  private coverGraces(): void {
    const osmd = this.osmd;
    const element = osmd?.cursor.cursorElement;
    if (!osmd || !element || osmd.cursor.Hidden || osmd.cursor.Iterator.EndReached) return;
    let left = Infinity;
    for (const v of osmd.cursor.Iterator.CurrentVoiceEntries) {
      if (!v.IsGrace || v.GraceAfterMainNote) continue;
      for (const n of v.Notes) {
        const box = (osmd.EngravingRules.GNote(n) as { getSVGGElement?: () => SVGGElement } | undefined)?.getSVGGElement?.()?.getBoundingClientRect();
        if (box && box.width) left = Math.min(left, box.left);
      }
    }
    const cursorBox = element.getBoundingClientRect();
    const extra = cursorBox.left - left + 2;
    if (!Number.isFinite(extra) || extra <= 0 || !cursorBox.width) return;
    // the element's pixels may be scaled by the page (zoom): convert from screen pixels
    // (OSMD sets left and the width attribute again on every move)
    const scale = element.width / cursorBox.width || 1;
    element.style.left = `${parseFloat(element.style.left) - extra * scale}px`;
    element.width = Math.round(element.width + extra * scale);
  }

  stop(out: GainNode | undefined = this.currentOut): void {
    this.following.set(false);
    this.follower = undefined;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (out) {
      // silence what is already scheduled
      out.gain.setTargetAtTime(0, out.context.currentTime, 0.02);
      setTimeout(() => out.disconnect(), 200);
    }
    this.currentOut = undefined;
    this.playing.set(false);
    if (this.osmd?.Sheet) {
      this.osmd.cursor.reset();
      this.osmd.cursor.hide();
    }
  }

  /** The notes of every cursor step, in the current transposition. */
  private events(): ScoreEvent[] {
    const osmd = this.osmd!;
    osmd.cursor.reset();
    const it = osmd.cursor.Iterator.clone();
    const events: ScoreEvent[] = [];
    while (!it.EndReached) {
      const notes: ScoreEvent['notes'] = [];
      const graces: ScoreEvent['notes'] = [];
      for (const v of it.CurrentVoiceEntries) {
        const staff = v.ParentSourceStaffEntry?.ParentStaff;
        const index = Math.max(0, staff?.ParentInstrument?.Staves.indexOf(staff) ?? 0);
        if (v.IsGrace) {
          for (const n of v.Notes) if (!n.isRest()) graces.push({ midi: n.halfTone + MIDI_OFFSET, length: 0, staff: index });
        } else {
          notes.push(...soundingNotes(v.Notes).map((n) => ({ ...n, staff: index })));
        }
      }
      // in playback order: currentTimeStamp is the place in the printed score and goes back at a repeat
      events.push({ time: it.CurrentEnrolledTimestamp.RealValue, notes, graces, measure: it.CurrentMeasureIndex });
      it.moveToNext();
    }
    return events;
  }

  // ---- page --------------------------------------------------------------------------

  onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const scroller = this.host().nativeElement.parentElement;
    if (!scroller) return;
    if (e.key === ' ' && !e.repeat) {
      e.preventDefault();
      this.togglePlay();
    } else if (['PageDown', 'ArrowRight', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      this.scroll(scroller, 1);
    } else if (['PageUp', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      this.scroll(scroller, -1);
    }
  }

  /** The MIDI piano's page-turn pedal or key (#99) */
  pedal(action: 'next' | 'prev'): void {
    const scroller = this.host().nativeElement.parentElement;
    if (scroller) this.scroll(scroller, action === 'next' ? 1 : -1);
  }

  /** A page turn (pedal): most of a screen, or on to the next piece of the setlist at the end. */
  private scroll(el: HTMLElement, direction: 1 | -1): void {
    const atEnd = direction > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 4 : el.scrollTop <= 0;
    if (atEnd && this.play.go(direction)) return;
    el.scrollBy({ top: direction * el.clientHeight * 0.85, behavior: 'smooth' });
  }

  onResize(): void {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      if (!this.playing()) this.render();
    }, 250);
  }

  private async requestWakeLock(): Promise<void> {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        this.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      // not allowed: the screen may dim
    }
  }
}

type Osmd = typeof import('opensheetmusicdisplay');

/**
 * OpenSheetMusicDisplay is CommonJS: the production build puts its exports under `default`,
 * the development server does not.
 */
async function loadOsmd(): Promise<Osmd> {
  const mod = (await import('opensheetmusicdisplay')) as Osmd & { default?: Osmd };
  return mod.OpenSheetMusicDisplay ? mod : mod.default!;
}

const HAND_KEY = 'notenbank.followHand';

function readHand(): Hand {
  try {
    const h = localStorage.getItem(HAND_KEY);
    return h === 'right' || h === 'left' ? h : 'both';
  } catch {
    return 'both';
  }
}
