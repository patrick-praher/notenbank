import { ScoreFollower } from './follow';

// C D (rest) [C E G] F
const STEPS = [[60], [62], [], [60, 64, 67], [65]];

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
    expect(f.play(60).moved).toBe(false);
    expect(f.expected).toEqual([64]);
    expect(f.play(64)).toMatchObject({ index: 4, moved: true });
  });

  it('ignores wrong notes and a repeated key', () => {
    const f = new ScoreFollower(STEPS);
    expect(f.play(61)).toMatchObject({ index: 0, moved: false, wrong: true });
    f.play(60);
    f.play(62);
    f.play(60);
    expect(f.play(60)).toMatchObject({ moved: false, wrong: false }); // struck again
  });

  it('jumps ahead when a later note comes (a step was left out)', () => {
    const f = new ScoreFollower(STEPS);
    expect(f.play(62)).toMatchObject({ index: 3, moved: true }); // C was left out
    expect(f.play(65)).toMatchObject({ index: 5, finished: true }); // the chord too
  });

  it('does not jump further than a few steps', () => {
    const f = new ScoreFollower([[60], [62], [64], [65], [67], [69]]);
    expect(f.play(69).wrong).toBe(true);
    expect(f.index).toBe(0);
  });

  it('is finished after the last step', () => {
    const f = new ScoreFollower([[60]]);
    expect(f.play(60).finished).toBe(true);
    expect(f.play(60)).toMatchObject({ moved: false, finished: true });
  });
});
