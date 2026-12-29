/**
 * The cursor steps of a MusicXML score, read without a browser: like OpenSheetMusicDisplay's
 * cursor, one step per moment a note or rest starts, repeats played twice, tied notes once.
 * Grace notes become optional notes of the step they lead to. Staff 1 is the right hand.
 */
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

export type Hand = 'both' | 'right' | 'left';

export interface ScoreNote { midi: number; staff: number }
export interface Step { notes: ScoreNote[]; grace: ScoreNote[]; measure: number }

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export async function readScore(path: string): Promise<string> {
  const bytes = readFileSync(path);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return bytes.toString('utf8'); // not a zip: plain MusicXML
  const zip = await JSZip.loadAsync(bytes);
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const root = container && /full-path="([^"]+)"/.exec(container)?.[1];
  const file = (root && zip.file(root)) ?? Object.values(zip.files).find((f) => /\.(xml|musicxml)$/.test(f.name) && !f.name.startsWith('META-INF'));
  if (!file) throw new Error('no score in the .mxl file');
  return file.async('string');
}

const tag = (xml: string, name: string) => new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(xml)?.[1];
const has = (xml: string, name: string) => new RegExp(`<${name}\\b`).test(xml);

export function steps(xml: string): Step[] {
  const parts = [...xml.matchAll(/<part\s+id="[^"]*">([\s\S]*?)<\/part>/g)].map((m) => m[1]);
  // measure order with repeats (simple repeats; endings are played every time)
  const first = [...parts[0].matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)].map((m) => m[1]);
  const order: number[] = [];
  let repeatFrom = 0;
  const repeated = new Set<number>();
  for (let i = 0; i < first.length; i++) {
    if (/<repeat direction="forward"/.test(first[i])) repeatFrom = i;
    order.push(i);
    if (/<repeat direction="backward"/.test(first[i]) && !repeated.has(i)) {
      repeated.add(i);
      i = repeatFrom - 1;
    }
  }

  const byTime = new Map<number, Step>();
  for (const part of parts) {
    const measures = [...part.matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)].map((m) => m[1]);
    let divisions = 1;
    let start = 0; // in quarter notes
    for (const m of order) {
      const measure = measures[m] ?? '';
      let t = 0;
      let last = 0;
      let longest = 0;
      for (const el of measure.matchAll(/<(note|backup|forward|attributes)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
        const [, kind, body] = el;
        const dur = Number(tag(body, 'duration') ?? 0) / divisions;
        if (kind === 'attributes') { divisions = Number(tag(body, 'divisions') ?? divisions); continue; }
        if (kind === 'backup') { t -= dur; continue; }
        if (kind === 'forward') { t += dur; longest = Math.max(longest, t); continue; }
        const grace = has(body, 'grace');
        const chord = has(body, 'chord');
        const onset = chord ? last : t;
        if (!chord && !grace) { last = t; t += dur; longest = Math.max(longest, t); }
        if (has(body, 'cue')) continue;
        const time = Math.round((start + onset) * 1000) / 1000;
        const step = byTime.get(time) ?? { notes: [], grace: [], measure: m + 1 };
        byTime.set(time, step);
        const pitch = tag(body, 'pitch');
        if (!pitch) continue; // a rest: an empty step
        const ties = [...body.matchAll(/<tie type="(start|stop)"/g)].map((x) => x[1]);
        if (ties.includes('stop')) continue; // sounds on from before
        const midi = (Number(tag(pitch, 'octave')) + 1) * 12 + PC[tag(pitch, 'step')!] + Number(tag(pitch, 'alter') ?? 0);
        const note = { midi, staff: Number(tag(body, 'staff') ?? 1) };
        (grace ? step.grace : step.notes).push(note);
      }
      start += longest;
    }
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s);
}

/** The steps for one hand: staff 1 is the right hand, every other staff the left. */
export function forHand(all: readonly Step[], hand: Hand): Step[] {
  const keep = (n: ScoreNote) => hand === 'both' || (hand === 'right') === (n.staff === 1);
  return all.map((s) => ({ ...s, notes: s.notes.filter(keep), grace: s.grace.filter(keep) }));
}
