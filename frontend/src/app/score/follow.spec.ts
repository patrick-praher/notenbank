import { ScoreFollower, stepOfBar, stepsFor } from './follow';

// C D (rest) [C E G] F
const STEPS = [[60], [62], [], [60, 64, 67], [65]];
const SCALE = [[60], [62], [64], [65], [67], [69], [71], [72], [74], [76]];

describe('score following', () => {
  it('starts at the first note and moves on note by note, over rests', () => {
    const f = new ScoreFollower([[], ...STEPS]);
    expect(f.index).toBe(1);
    expect(f.play(60)).toMatchObject({ index: 2, moved: true, wrong: false });
    expect(f.play(62)).toMatchObject({ index: 4, moved: true }); // the rest is skipped
  });

  it('waits for every note of a chord, in any order', () => {
    const f = new ScoreFollower(STEPS);
    f.play(60);
    f.play(62);
    expect(f.play(67).moved).toBe(false);
    expect(f.play(60).moved).toBe(false); // struck again: no mistake
    expect(f.expected).toEqual([64]);
    expect(f.play(64)).toMatchObject({ index: 4, moved: true });
  });

  it('ignores wrong notes', () => {
    const f = new ScoreFollower(STEPS);
    expect(f.play(61)).toMatchObject({ index: 0, moved: false, wrong: true });
    expect(f.play(60)).toMatchObject({ index: 1, wrong: false });
  });

  it('does not skip on a single note from further on', () => {
    const f = new ScoreFollower(SCALE);
    expect(f.play(64)).toMatchObject({ index: 0, moved: false, wrong: true });
    expect(f.play(60)).toMatchObject({ index: 1, moved: true }); // it was a slip
  });

  it('skips once two notes in a row fit further on', () => {
    const f = new ScoreFollower(SCALE);
    f.play(62); // C left out
    expect(f.play(64)).toMatchObject({ index: 3, moved: true, wrong: false });
  });

  it('needs four notes in a row for a longer skip', () => {
    const f = new ScoreFollower(SCALE);
    f.play(67); f.play(69); f.play(71);
    expect(f.index).toBe(0);
    expect(f.play(72)).toMatchObject({ index: 8, moved: true });
  });

  it('goes back when a passage is played again (four notes)', () => {
    const f = new ScoreFollower(SCALE);
    for (const n of [60, 62, 64, 65, 67, 69]) f.play(n);
    expect(f.index).toBe(6);
    f.play(62); f.play(64); f.play(65);
    expect(f.index).toBe(6);
    expect(f.play(67)).toMatchObject({ index: 5, moved: true });
  });

  it('goes on after half a chord when the next step comes', () => {
    const f = new ScoreFollower([[57, 60, 64, 72], [74]]);
    f.play(57);
    f.play(64);
    expect(f.play(74)).toMatchObject({ index: 2, finished: true, wrong: false });
  });

  it('allows grace notes, also one that is the main note', () => {
    // grace E F before E, then D#
    const f = new ScoreFollower([{ notes: [72] }, { notes: [76], optional: [76, 77] }, { notes: [75] }]);
    f.play(72);
    expect(f.play(76)).toMatchObject({ index: 1, moved: false, wrong: false });
    expect(f.play(77)).toMatchObject({ index: 1, wrong: false });
    expect(f.play(76)).toMatchObject({ index: 2, moved: true });
    // without the grace notes the E is taken for one, and D# still goes on
    const g = new ScoreFollower([{ notes: [72] }, { notes: [76], optional: [76, 77] }, { notes: [75] }, { notes: [76] }]);
    g.play(72);
    g.play(76);
    expect(g.play(75)).toMatchObject({ index: 3, moved: true, wrong: false });
  });

  it('is finished after the last step', () => {
    const f = new ScoreFollower([[60]]);
    expect(f.play(60).finished).toBe(true);
    expect(f.play(60)).toMatchObject({ moved: false, finished: true });
  });

  it('follows one hand: the upper staff is the right hand', () => {
    const events = [
      { notes: [{ midi: 45, staff: 1 }, { midi: 64, staff: 0 }] },
      { notes: [{ midi: 57, staff: 1 }, { midi: 60, staff: 1 }], graces: [{ midi: 65, staff: 0 }] },
    ];
    expect(stepsFor(events, 'right')).toEqual([{ notes: [64], optional: [] }, { notes: [], optional: [65] }]);
    expect(stepsFor(events, 'left').map((s) => s.notes)).toEqual([[45], [57, 60]]);
    expect(stepsFor(events, 'both')[0].notes).toEqual([45, 64]);
    const right = new ScoreFollower(stepsFor(events, 'right'));
    expect(right.play(64).finished).toBe(true); // the left-hand step is skipped
  });

  it('starts again at a tapped step, at its first note for the hand', () => {
    const f = new ScoreFollower([[60], [62], [], [64], [65]]);
    expect(f.startAt(2)).toBe(3); // the rest is passed over
    expect(f.play(64)).toMatchObject({ index: 4, moved: true, wrong: false });
    expect(f.startAt(0)).toBe(0);
    expect(f.play(60).index).toBe(1);
  });
});

describe('stepOfBar', () => {
  // bars of each step, with bar 1–2 repeated: 0 0 1 1 | 1 1 2 2 | 3
  const bars = [0, 0, 1, 1, 2, 2, 1, 1, 2, 2, 3];
  it('finds the first step of the bar in the pass nearest to the player', () => {
    expect(stepOfBar(bars, 0, 0)).toBe(0);
    expect(stepOfBar(bars, 1, 1)).toBe(2);
    expect(stepOfBar(bars, 1, 8)).toBe(6); // second pass of the repeat
    expect(stepOfBar(bars, 3, 0)).toBe(10);
    expect(stepOfBar(bars, 7, 0)).toBe(-1);
  });
});
