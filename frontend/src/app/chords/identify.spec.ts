import { identifyChord } from './identify';

const C4 = 60;

describe('identifyChord', () => {
  it('names triads and sevenths in root position', () => {
    expect(identifyChord([C4, 64, 67])?.name).toBe('C');
    expect(identifyChord([57, 60, 64])?.name).toBe('Am');
    expect(identifyChord([55, 59, 62, 65])?.name).toBe('G7');
    expect(identifyChord([C4, 64, 67, 71])?.name).toBe('Cmaj7');
    expect(identifyChord([62, 65, 69, 72])?.name).toBe('Dm7');
    expect(identifyChord([C4, 65, 67])?.name).toBe('Csus4');
  });

  it('knows inversions by the lowest key, in any octave and with doubled notes', () => {
    expect(identifyChord([52, 60, 67, 72])?.name).toBe('C/E');
    expect(identifyChord([36, 48, 64, 67, 72, 76])?.name).toBe('C');
  });

  it('spells with flats when asked', () => {
    expect(identifyChord([58, 62, 65], [], true)?.name).toBe('Bb');
    expect(identifyChord([58, 62, 65])?.name).toBe('A#');
  });

  it('prefers the name the song uses, and says it is in the song', () => {
    // A C E G is Am7 or C6/A: the song has Am7
    expect(identifyChord([57, 60, 64, 67], ['F', 'Am7'])).toEqual({ name: 'Am7', inSong: true });
    // the same notes as the song's Bb, spelled as the song does even without flats asked
    expect(identifyChord([58, 62, 65], ['Bb', 'F'])).toEqual({ name: 'Bb', inSong: true });
    expect(identifyChord([C4, 64, 67], ['G', 'D'])).toEqual({ name: 'C', inSong: false });
    // an inversion of a song chord still counts
    expect(identifyChord([52, 55, 60], ['C', 'G'])).toEqual({ name: 'C', inSong: true });
  });

  it('needs three notes, unless the song has the power chord', () => {
    expect(identifyChord([C4])).toBeNull();
    expect(identifyChord([C4, 67])).toBeNull();
    expect(identifyChord([C4, 67], ['C5'])).toEqual({ name: 'C5', inSong: true });
    expect(identifyChord([C4, 61, 62])).toBeNull(); // a cluster
  });
});

describe('voicingOf', () => {
  it('draws the held keys from the C below the lowest one', async () => {
    const { voicingOf } = await import('./held-chord');
    expect(voicingOf([64, 60, 67])).toMatchObject({ keys: [0, 4, 7], names: ['C4', 'E4', 'G4'], octaves: 2 });
    expect(voicingOf([52, 60, 79])).toMatchObject({ keys: [4, 12, 31], octaves: 3 });
    expect(voicingOf([36, 88]).keys).toEqual([0, 28]); // folded into three octaves
  });
});
