/**
 * Following a played score (#100): the notes of each cursor step are expected one after the
 * other, a chord in any order.
 *
 * - A wrong note is ignored (and reported), the cursor stays.
 * - Skips need confirmation: notes from a later step move the cursor only once two notes in a row
 *   fit there (four when it is further ahead), so a single stray note does not jump ahead.
 * - Going back to practise a passage again: four notes in a row that fit there.
 * - A chord played at least half may be left for the next step (a missed chord note).
 * - Grace notes, a struck-again note and the notes of the step just played are no mistakes.
 */

/** steps ahead that two notes in a row are enough for */
const NEAR = 3;
/** how far the player may skip ahead, or go back, with FAR_CONFIRM notes in a row */
const FAR_AHEAD = 8;
const FAR_BACK = 12;
const NEAR_CONFIRM = 2;
const FAR_CONFIRM = 4;
/** unmatched notes kept to find where the player went on */
const BUFFER = 8;

export interface FollowStep {
  /** the notes to play (MIDI); empty for rests */
  notes: readonly number[];
  /** notes that may come before them without being wrong (grace notes) */
  optional?: readonly number[];
}

export interface FollowResult {
  /** the step the player is at now (index into the steps; steps.length when finished) */
  index: number;
  moved: boolean;
  /** the note fits neither here nor (yet) anywhere else */
  wrong: boolean;
  finished: boolean;
}

interface Position {
  current: number;
  remaining: Set<number>;
  /** grace notes of this step already played */
  graces: Set<number>;
}

export class ScoreFollower {
  private readonly steps: readonly FollowStep[];
  private pos: Position;
  /** the step completed last, so its notes struck again are no mistake */
  private previous = -1;
  private buffer: number[] = [];

  constructor(steps: readonly (FollowStep | readonly number[])[]) {
    this.steps = steps.map((s) => (Array.isArray(s) ? { notes: s as readonly number[] } : (s as FollowStep)));
    this.pos = this.at(this.nextPlayable(0));
  }

  get index(): number {
    return this.pos.current;
  }

  get finished(): boolean {
    return this.pos.current >= this.steps.length;
  }

  /** The notes still to play at the current step */
  get expected(): number[] {
    return [...this.pos.remaining];
  }

  /** Starts again at a step (a tapped bar): its first note for this hand. */
  startAt(step: number): number {
    this.pos = this.at(this.nextPlayable(Math.max(0, step)));
    this.previous = -1;
    this.buffer = [];
    return this.pos.current;
  }

  play(note: number): FollowResult {
    const before = this.pos.current;
    if (this.finished) return this.result(before, false);
    const step = this.steps[before];

    if (this.grace(this.pos, note)) return this.result(before, false);
    if (this.pos.remaining.has(note)) {
      this.buffer = [];
      this.consume(this.pos, note);
      return this.result(before, false);
    }
    // half a chord, or a note that was taken for a grace note, is enough to go on
    const next = this.nextPlayable(before + 1);
    const played = step.notes.length - this.pos.remaining.size;
    const halfChord = step.notes.length > 1 && played * 2 >= step.notes.length;
    const byGrace = [...this.pos.remaining].every((n) => this.pos.graces.has(n));
    if ((halfChord || byGrace) && this.steps[next]?.notes.includes(note)) {
      this.buffer = [];
      this.previous = before;
      this.pos = this.at(next);
      this.consume(this.pos, note);
      return this.result(before, false);
    }

    // somewhere else? only once enough notes in a row fit there
    this.buffer = [...this.buffer, note].slice(-BUFFER);
    for (let from = 0; from < this.buffer.length; from++) {
      const found = this.resync(this.buffer.slice(from));
      if (found) {
        this.buffer = [];
        this.previous = -1;
        this.pos = found;
        return this.result(before, false);
      }
    }
    return this.result(before, !this.harmless(note, step, next));
  }

  /** a grace note before the step: counted once, before any of the step's notes */
  private grace(pos: Position, note: number): boolean {
    const step = this.steps[pos.current];
    if (!step) return false;
    const untouched = pos.remaining.size === step.notes.length;
    if (!untouched || !step.optional?.includes(note) || pos.graces.has(note)) return false;
    pos.graces.add(note);
    return true;
  }

  /** the same note again, a grace note, or the notes of the step just played */
  private harmless(note: number, step: FollowStep, next: number): boolean {
    const prev = this.previous >= 0 ? this.steps[this.previous] : null;
    return step.notes.includes(note)
      || !!step.optional?.includes(note)
      || !!this.steps[next]?.optional?.includes(note)
      || !!prev?.notes.includes(note) || !!prev?.optional?.includes(note);
  }

  /** Where these notes, played in a row, lead to – nearest first, ahead before back. */
  private resync(notes: readonly number[]): Position | null {
    const candidates: { start: number; need: number }[] = [];
    let start = this.pos.current;
    for (let k = 1; k <= FAR_AHEAD; k++) {
      start = this.nextPlayable(start + 1);
      if (start >= this.steps.length) break;
      candidates.push({ start, need: k <= NEAR ? NEAR_CONFIRM : FAR_CONFIRM });
    }
    start = this.pos.current;
    for (let k = 1; k <= FAR_BACK; k++) {
      start = this.previousPlayable(start - 1);
      if (start < 0) break;
      candidates.push({ start, need: FAR_CONFIRM });
    }
    for (const c of candidates) {
      if (notes.length < c.need) continue;
      const pos = this.at(c.start);
      let matched = 0;
      const fit = notes.every((n) => {
        if (this.grace(pos, n)) return true;
        if (pos.current >= this.steps.length || !pos.remaining.has(n)) return false;
        this.consume(pos, n);
        matched++;
        return true;
      });
      if (fit && matched >= c.need) return pos;
    }
    return null;
  }

  private consume(pos: Position, note: number): void {
    pos.remaining.delete(note);
    if (pos.remaining.size) return;
    if (pos === this.pos) this.previous = pos.current;
    Object.assign(pos, this.at(this.nextPlayable(pos.current + 1)));
  }

  private nextPlayable(from: number): number {
    let i = from;
    while (i < this.steps.length && !this.steps[i].notes.length) i++;
    return i;
  }

  private previousPlayable(from: number): number {
    let i = from;
    while (i >= 0 && !this.steps[i].notes.length) i--;
    return i;
  }

  private at(i: number): Position {
    return { current: i, remaining: new Set(this.steps[i]?.notes ?? []), graces: new Set() };
  }

  private result(before: number, wrong: boolean): FollowResult {
    return { index: this.pos.current, moved: this.pos.current !== before, wrong, finished: this.finished };
  }
}

/** Which hand to follow: on a piano staff the upper staff is the right hand, the lower the left. */
export type Hand = 'both' | 'right' | 'left';

export interface StaffNote {
  midi: number;
  /** staff within its instrument: 0 = upper (right hand) */
  staff?: number;
}

/** The steps for one hand; grace notes become optional notes. */
export function stepsFor(events: readonly { notes: readonly StaffNote[]; graces?: readonly StaffNote[] }[], hand: Hand): FollowStep[] {
  const keep = (n: StaffNote) => hand === 'both' || (hand === 'right') === ((n.staff ?? 0) === 0);
  return events.map((e) => ({
    notes: [...new Set(e.notes.filter(keep).map((n) => n.midi))],
    optional: (e.graces ?? []).filter(keep).map((n) => n.midi),
  }));
}

/**
 * The step a tapped bar starts at: its first step, in the pass (with repeats) nearest to where
 * the player is now. -1 when the bar has no steps.
 */
export function stepOfBar(measures: readonly number[], bar: number, now: number): number {
  let best = -1;
  for (let i = 0; i < measures.length; i++) {
    if (measures[i] !== bar || (i > 0 && measures[i - 1] === bar)) continue; // first step of each pass
    if (best < 0 || Math.abs(i - now) < Math.abs(best - now)) best = i;
  }
  return best;
}
