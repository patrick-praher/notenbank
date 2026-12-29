/**
 * Following a played score (#100): the notes of each cursor step are expected one after the
 * other. Wrong notes are ignored, a step that was left out is skipped when the notes of a later
 * one come, and a chord counts once all its notes were played (in any order).
 */

/** how many steps ahead a played note may jump, so a slip does not lose the place */
const LOOKAHEAD = 3;

export interface FollowResult {
  /** the step the player is at now (index into the steps; steps.length when finished) */
  index: number;
  moved: boolean;
  /** the note belongs neither to this step nor to the next few */
  wrong: boolean;
  finished: boolean;
}

export class ScoreFollower {
  private current = -1;
  private remaining = new Set<number>();

  /** @param steps the MIDI notes that start at each cursor step; empty for rests */
  constructor(private readonly steps: readonly (readonly number[])[]) {
    this.goTo(this.nextPlayable(0));
  }

  get index(): number {
    return this.current;
  }

  get finished(): boolean {
    return this.current >= this.steps.length;
  }

  /** The notes still to play at the current step */
  get expected(): number[] {
    return [...this.remaining];
  }

  play(note: number): FollowResult {
    const before = this.current;
    if (this.finished) return this.result(before, false);
    if (this.remaining.has(note)) {
      this.remaining.delete(note);
      if (!this.remaining.size) this.goTo(this.nextPlayable(this.current + 1));
      return this.result(before, false);
    }
    // the same note again (a repeated key while the chord is not complete) is no mistake
    if (this.steps[this.current]?.includes(note)) return this.result(before, false);
    let j = this.current;
    for (let k = 0; k < LOOKAHEAD; k++) {
      j = this.nextPlayable(j + 1);
      if (j >= this.steps.length) break;
      if (this.steps[j].includes(note)) {
        this.goTo(j);
        this.remaining.delete(note);
        if (!this.remaining.size) this.goTo(this.nextPlayable(j + 1));
        return this.result(before, false);
      }
    }
    return this.result(before, true);
  }

  private nextPlayable(from: number): number {
    let i = from;
    while (i < this.steps.length && !this.steps[i].length) i++;
    return i;
  }

  private goTo(i: number): void {
    this.current = i;
    this.remaining = new Set(this.steps[i] ?? []);
  }

  private result(before: number, wrong: boolean): FollowResult {
    return { index: this.current, moved: this.current !== before, wrong, finished: this.finished };
  }
}
