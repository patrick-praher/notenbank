import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

/**
 * A MIDI keyboard or digital piano (#98): read with Web MIDI on this device only, nothing goes to
 * the server. Bluetooth pianos appear once Android has paired them (e.g. with a BLE-MIDI app).
 */

/** A pedal (control change) or a key (note) that turns pages (#99) */
export interface MidiTrigger {
  kind: 'cc' | 'note';
  number: number;
}

export interface MidiTurnKeys {
  next: MidiTrigger | null;
  prev: MidiTrigger | null;
}

/** What arrived, already decoded */
export type MidiMessage =
  | { type: 'noteon'; note: number; velocity: number }
  | { type: 'noteoff'; note: number }
  | { type: 'cc'; controller: number; value: number };

export type MidiState = 'off' | 'unsupported' | 'asking' | 'denied' | 'ready';

/** Decodes the bytes of one message; channel is ignored, running status is not used by Web MIDI. */
export function decode(data: ArrayLike<number>): MidiMessage | null {
  if (data.length < 2) return null;
  const status = data[0] & 0xf0;
  const a = data[1] & 0x7f;
  const b = (data[2] ?? 0) & 0x7f;
  if (status === 0x90) return b > 0 ? { type: 'noteon', note: a, velocity: b } : { type: 'noteoff', note: a };
  if (status === 0x80) return { type: 'noteoff', note: a };
  if (status === 0xb0 && data.length >= 3) return { type: 'cc', controller: a, value: b };
  return null;
}

/** The trigger a message stands for: a key going down or a pedal being pressed (value ≥ 64). */
export function triggerOf(m: MidiMessage): MidiTrigger | null {
  if (m.type === 'noteon') return { kind: 'note', number: m.note };
  if (m.type === 'cc' && m.value >= 64) return { kind: 'cc', number: m.controller };
  return null;
}

export function sameTrigger(a: MidiTrigger | null, b: MidiTrigger | null): boolean {
  return !!a && !!b && a.kind === b.kind && a.number === b.number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(note: number): string {
  return NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);
}

const PEDALS: Record<number, string> = {
  64: $localize`Haltepedal`, 66: $localize`Sostenutopedal`, 67: $localize`Leisepedal (Soft)`,
};

export function triggerLabel(t: MidiTrigger | null): string {
  if (!t) return $localize`nicht festgelegt`;
  if (t.kind === 'note') return $localize`Taste ${noteName(t.number)}:note:`;
  return PEDALS[t.number] ?? $localize`Regler ${t.number}:number:`;
}

const KEY = 'notenbank.midi';

interface Stored { enabled: boolean; input: string | null; turn: MidiTurnKeys }

function readStored(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    return { enabled: !!s?.enabled, input: s?.input ?? null, turn: s?.turn ?? { next: null, prev: null } };
  } catch {
    return { enabled: false, input: null, turn: { next: null, prev: null } };
  }
}

@Injectable({ providedIn: 'root' })
export class MidiInput {
  readonly state = signal<MidiState>('off');
  readonly inputs = signal<{ id: string; name: string }[]>([]);
  /** chosen input; null = all inputs */
  readonly selected = signal<string | null>(readStored().input);
  readonly turnKeys = signal<MidiTurnKeys>(readStored().turn);
  /** the keys held down now, as MIDI note numbers */
  readonly held = signal<ReadonlySet<number>>(new Set());
  /** the last message, to see that the piano is connected */
  readonly last = signal<MidiMessage | null>(null);
  /** set while the settings wait for a pedal or key to assign */
  readonly learning = signal<keyof MidiTurnKeys | null>(null);

  readonly messages = new Subject<MidiMessage>();
  /** page turns asked for with the piano (#99) */
  readonly turns = new Subject<'next' | 'prev'>();

  private access?: MIDIAccess;

  constructor() {
    if (readStored().enabled) void this.enable();
    inject(DestroyRef).onDestroy(() => this.detach());
  }

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  /** Asks for MIDI (Chrome asks the user once) and listens to the chosen input. */
  async enable(): Promise<void> {
    if (!this.supported) {
      this.state.set('unsupported');
      return;
    }
    this.state.set('asking');
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch {
      this.state.set('denied');
      this.store({ enabled: false });
      return;
    }
    this.access.onstatechange = () => this.attach();
    this.state.set('ready');
    this.store({ enabled: true });
    this.attach();
  }

  disable(): void {
    this.detach();
    if (this.access) this.access.onstatechange = null;
    this.access = undefined;
    this.inputs.set([]);
    this.held.set(new Set());
    this.state.set('off');
    this.store({ enabled: false });
  }

  choose(id: string | null): void {
    this.selected.set(id);
    this.store({ input: id });
    this.attach();
  }

  setTurnKey(action: keyof MidiTurnKeys, trigger: MidiTrigger | null): void {
    const other = action === 'next' ? 'prev' : 'next';
    this.turnKeys.update((t) => ({
      ...t, [action]: trigger, [other]: sameTrigger(t[other], trigger) ? null : t[other],
    }));
    this.store({ turn: this.turnKeys() });
  }

  /** Feeds a message in, as the piano would (also used by the tests). */
  receive(m: MidiMessage): void {
    this.last.set(m);
    if (m.type === 'noteon') this.held.update((s) => new Set(s).add(m.note));
    if (m.type === 'noteoff') this.held.update((s) => { const n = new Set(s); n.delete(m.note); return n; });
    const trigger = triggerOf(m);
    const learning = this.learning();
    if (learning && trigger) {
      this.setTurnKey(learning, trigger);
      this.learning.set(null);
      return;
    }
    if (trigger) {
      const t = this.turnKeys();
      if (sameTrigger(t.next, trigger)) { this.turns.next('next'); return; }
      if (sameTrigger(t.prev, trigger)) { this.turns.next('prev'); return; }
    }
    this.messages.next(m);
  }

  private attach(): void {
    this.detach();
    const access = this.access;
    if (!access) return;
    const list = [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name ?? i.id }));
    this.inputs.set(list);
    const chosen = this.selected();
    for (const input of access.inputs.values()) {
      if (chosen && input.id !== chosen && list.some((i) => i.id === chosen)) continue;
      input.onmidimessage = (e) => {
        const m = e.data && decode(e.data);
        if (m) this.receive(m);
      };
    }
  }

  private detach(): void {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) input.onmidimessage = null;
  }

  private store(patch: Partial<Stored>): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...readStored(), ...patch }));
    } catch { /* storage blocked: only for this visit */ }
  }
}
