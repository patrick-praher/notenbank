import { TestBed } from '@angular/core/testing';
import { decode, MidiInput, noteName, triggerLabel, triggerOf } from './midi';

describe('midi', () => {
  afterEach(() => localStorage.removeItem('notenbank.midi'));

  it('decodes notes and pedals on any channel', () => {
    expect(decode([0x90, 60, 100])).toEqual({ type: 'noteon', note: 60, velocity: 100 });
    expect(decode([0x93, 60, 0])).toEqual({ type: 'noteoff', note: 60 }); // note on with velocity 0
    expect(decode([0x80, 60, 40])).toEqual({ type: 'noteoff', note: 60 });
    expect(decode([0xb0, 67, 127])).toEqual({ type: 'cc', controller: 67, value: 127 });
    expect(decode([0xf8])).toBeNull(); // clock
    expect(decode([0xe0, 0, 64])).toBeNull(); // pitch bend
  });

  it('names keys and pedals', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(21)).toBe('A0');
    expect(triggerLabel({ kind: 'cc', number: 67 })).toBe('Leisepedal (Soft)');
    expect(triggerLabel({ kind: 'note', number: 108 })).toBe('Taste C8');
    expect(triggerOf({ type: 'cc', controller: 67, value: 20 })).toBeNull(); // pedal let go
  });

  it('learns a pedal and then turns pages with it instead of passing it on', () => {
    const midi = TestBed.inject(MidiInput);
    const turns: string[] = [];
    const passed: unknown[] = [];
    midi.turns.subscribe((t) => turns.push(t));
    midi.messages.subscribe((m) => passed.push(m));

    midi.learning.set('next');
    midi.receive({ type: 'cc', controller: 67, value: 127 });
    expect(midi.turnKeys().next).toEqual({ kind: 'cc', number: 67 });
    expect(midi.learning()).toBeNull();

    midi.receive({ type: 'cc', controller: 67, value: 0 });
    midi.receive({ type: 'cc', controller: 67, value: 127 });
    expect(turns).toEqual(['next']);
    midi.receive({ type: 'noteon', note: 60, velocity: 80 });
    expect(passed).toHaveLength(2); // the release of the pedal and the note
    expect(midi.held().has(60)).toBe(true);
    midi.receive({ type: 'noteoff', note: 60 });
    expect(midi.held().size).toBe(0);
  });

  it('gives a trigger to one action only and remembers it on the device', () => {
    const midi = TestBed.inject(MidiInput);
    midi.setTurnKey('next', { kind: 'note', number: 21 });
    midi.setTurnKey('prev', { kind: 'note', number: 21 });
    expect(midi.turnKeys()).toEqual({ next: null, prev: { kind: 'note', number: 21 } });
    expect(JSON.parse(localStorage.getItem('notenbank.midi')!).turn.prev).toEqual({ kind: 'note', number: 21 });
  });
});
