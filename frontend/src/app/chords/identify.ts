/**
 * Which chord is held on the MIDI piano (#101): the pitch classes of the keys are compared with
 * the chords the app knows; the lowest key decides the inversion (a slash chord when it is not
 * the root). A chord of the song with the same notes wins, so the name matches the sheet.
 */
import { parseChord, semitone } from './chord';
import { chordTones } from './chord-notes';

/** in order of preference when several fit the same notes (C6 = Am7/C: the simpler first) */
const QUALITIES = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'sus2', 'dim', 'aug', '6', 'm6', 'dim7', 'm7b5', 'add9', '9', 'madd9', 'm9', 'maj9', '7sus4', 'mmaj7', '5'];
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const TEMPLATES = QUALITIES.map((q) => ({ quality: q, pcs: pcSet(chordTones(q)!.map((t) => t.semitones)) }));

export interface HeldChord {
  name: string;
  /** a chord of the song has these notes */
  inSong: boolean;
}

function pcSet(semitones: readonly number[]): string {
  return [...new Set(semitones.map((s) => ((s % 12) + 12) % 12))].sort((a, b) => a - b).join(',');
}

/** Pitch classes of a chord name, as a key for comparing ("Am/C" and "C6" differ by the bass). */
function chordKey(name: string): { pcs: string; bass: number } | null {
  const c = parseChord(name);
  const tones = c && chordTones(c.quality);
  if (!c || !tones) return null;
  const root = semitone(c.root);
  const bass = c.bass ? semitone(c.bass) : root;
  return { pcs: pcSet([...tones.map((t) => t.semitones + root), bass]), bass };
}

/**
 * The chord of the held keys (MIDI note numbers), or null for fewer than three different notes
 * or notes that are no known chord (two notes can be a power chord: only when the song has it).
 */
export function identifyChord(held: Iterable<number>, songChords: readonly string[] = [], flats = false): HeldChord | null {
  const notes = [...held].sort((a, b) => a - b);
  if (!notes.length) return null;
  const pcs = pcSet(notes);
  const bass = notes[0] % 12;
  const count = pcs.split(',').length;
  if (count < 2) return null;

  // a chord of the song with exactly these notes and this bass, else with these notes
  const song = songChords.map((name) => ({ name, key: chordKey(name) })).filter((s) => s.key?.pcs === pcs);
  const fromSong = song.find((s) => s.key!.bass === bass) ?? song.find(() => count >= 3);
  if (fromSong) return { name: fromSong.name, inSong: true };
  if (count < 3) return null;

  const names = flats ? FLATS : SHARPS;
  let best: { name: string; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const [i, t] of TEMPLATES.entries()) {
      if (pcSet(t.pcs.split(',').map((p) => Number(p) + root)) !== pcs) continue;
      // root in the bass is best, then the simpler chord
      const score = (root === bass ? 0 : 100) + i;
      if (!best || score < best.score) {
        best = { name: names[root] + t.quality + (root === bass ? '' : '/' + names[bass]), score };
      }
    }
  }
  return best && { name: best.name, inSong: false };
}
