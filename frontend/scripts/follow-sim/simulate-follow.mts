/**
 * Plays a MusicXML score many times, the way people practise, into the score follower and
 * measures how well the cursor keeps up (#100).
 *
 *   node scripts/follow-sim/simulate-follow.mts <score.mxl|musicxml> [--runs 200] [--seed 1]
 *        [--hand both|right|left] [--follower path/to/follow.ts]
 *
 * For every played note the simulation knows where the player really is; the follower is
 * compared with that: in step, behind (waiting for notes already played) or ahead (skipped
 * notes the player has not played yet – what feels like "skipping too easily").
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { forHand, readScore, steps } from './musicxml-steps.mts';
import type { Hand, Step } from './musicxml-steps.mts';

interface Follower { index: number; play(note: number): { wrong: boolean } }
type FollowerClass = new (steps: { notes: number[]; optional?: number[] }[]) => Follower;

const args = process.argv.slice(2);
const opt = (name: string, def: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!file) {
  console.error('usage: node scripts/follow-sim/simulate-follow.mts <score.mxl> [--runs 200] [--seed 1] [--hand both|right|left] [--follower file.ts]');
  process.exit(2);
}
const runs = Number(opt('runs', '200'));
const seed = Number(opt('seed', '1'));
const hands = (opt('hand', 'all') === 'all' ? ['both', 'right', 'left'] : [opt('hand', 'both')]) as Hand[];
const followerPath = resolve(opt('follower', new URL('../../src/app/score/follow.ts', import.meta.url).pathname));
const { ScoreFollower } = (await import(pathToFileURL(followerPath).href)) as { ScoreFollower: FollowerClass };

/** a small, seeded random generator, so runs can be repeated */
function rng(s: number): () => number {
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** How a player practises: chances per note / step. */
interface Player {
  name: string;
  /** hits a neighbouring key, then the right one */
  slip?: number;
  /** a wrong key and goes on without correcting */
  wrongStay?: number;
  /** leaves a single note out */
  skipNote?: number;
  /** leaves one note of a chord out */
  dropChordNote?: number;
  /** leaves a whole step out (a note and what sounds with it) */
  skipStep?: number;
  /** plays the grace notes too */
  grace?: boolean;
  /** goes back a few steps to practise them again */
  repeatBack?: number;
}

const PLAYERS: Player[] = [
  { name: 'sauber', grace: true },
  { name: 'vergreift sich & korrigiert', grace: true, slip: 0.06 },
  { name: 'falsche Töne, spielt weiter', grace: true, wrongStay: 0.05 },
  { name: 'lässt Akkordtöne aus', grace: true, dropChordNote: 0.2 },
  { name: 'lässt Töne aus', grace: true, skipNote: 0.05 },
  { name: 'überspringt Schritte', grace: true, skipStep: 0.04 },
  { name: 'wiederholt Stellen', grace: true, repeatBack: 0.02 },
  { name: 'Anfänger (alles)', grace: false, slip: 0.06, wrongStay: 0.03, dropChordNote: 0.15, skipNote: 0.03, repeatBack: 0.01 },
];

interface Event { note: number; /** where the player is after this note (the step they are on) */ truth: number; correct: boolean }

/** The notes a player plays, each with where they really are. */
function perform(score: Step[], p: Player, random: () => number): Event[] {
  const out: Event[] = [];
  const playable = score.map((s, i) => (s.notes.length ? i : -1)).filter((i) => i >= 0);
  const neighbour = (n: number) => n + (random() < 0.5 ? -1 : 1) * (random() < 0.7 ? 1 : 2);
  for (let k = 0; k < playable.length; k++) {
    const i = playable[k];
    const step = score[i];
    const next = playable[k + 1] ?? score.length;
    if (p.repeatBack && k > 4 && random() < p.repeatBack) {
      // back 2–4 steps, played cleanly up to here
      const back = 2 + Math.floor(random() * 3);
      for (let r = k - back; r < k; r++) {
        for (const n of score[playable[r]].notes) out.push({ note: n.midi, truth: playable[r], correct: false });
      }
    }
    if (p.skipStep && random() < p.skipStep) continue;
    if (p.grace) for (const g of step.grace) out.push({ note: g.midi, truth: i, correct: true });
    const notes = [...step.notes].sort(() => random() - 0.5); // a chord in any order
    if (p.dropChordNote && notes.length > 1 && random() < p.dropChordNote) notes.pop();
    notes.forEach((n, j) => {
      if (p.skipNote && notes.length === 1 && random() < p.skipNote) return;
      if (p.slip && random() < p.slip) out.push({ note: neighbour(n.midi), truth: i, correct: false });
      if (p.wrongStay && random() < p.wrongStay) {
        out.push({ note: neighbour(n.midi), truth: j === notes.length - 1 ? next : i, correct: false });
        return;
      }
      out.push({ note: n.midi, truth: j === notes.length - 1 ? next : i, correct: true });
    });
  }
  return out;
}

interface Stats { inStep: number; behind: number; ahead: number; aheadJumps: number; lost: number; falseWrong: number; reachedEnd: number; notes: number }

function run(score: Step[], p: Player, random: () => number): Stats {
  const follower = new ScoreFollower(score.map((s) => ({ notes: s.notes.map((n) => n.midi), optional: s.grace.map((n) => n.midi) })));
  const playable = score.map((s, i) => (s.notes.length ? i : -1)).filter((i) => i >= 0);
  const rank = (i: number) => { const r = playable.indexOf(i); return r < 0 ? playable.length : r; };
  const s: Stats = { inStep: 0, behind: 0, ahead: 0, aheadJumps: 0, lost: 0, falseWrong: 0, reachedEnd: 0, notes: 0 };
  let wasAhead = false;
  let behindFor = 0;
  for (const e of perform(score, p, random)) {
    const r = follower.play(e.note);
    if (r.wrong && e.correct) s.falseWrong++;
    const d = rank(follower.index) - rank(e.truth);
    s.notes++;
    if (d === 0) s.inStep++;
    else if (d < 0) s.behind++;
    else s.ahead++;
    if (d > 0 && !wasAhead) s.aheadJumps++;
    wasAhead = d > 0;
    behindFor = d < -1 ? behindFor + 1 : 0;
    if (behindFor === 8) s.lost++; // 8 notes on, still two steps or more behind
  }
  s.reachedEnd = follower.index >= score.length ? 1 : 0;
  return s;
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)} %` : '–');

const all = steps(await readScore(file));
console.log(`${file}\nFollower: ${followerPath}\n${runs} Durchläufe je Spielweise, Seed ${seed}\n`);
for (const hand of hands) {
  const score = forHand(all, hand);
  const playable = score.filter((s) => s.notes.length).length;
  console.log(`== Hand: ${hand} – ${playable} Schritte, ${score.reduce((n, s) => n + s.notes.length, 0)} Töne`);
  console.log('Spielweise'.padEnd(30) + 'im Schritt  voraus   Sprünge vor/Lauf  verloren/Lauf  „falsch“ bei richtigen/Lauf  bis zum Ende');
  for (const p of PLAYERS) {
    const random = rng(seed * 1000 + PLAYERS.indexOf(p));
    const sum: Stats = { inStep: 0, behind: 0, ahead: 0, aheadJumps: 0, lost: 0, falseWrong: 0, reachedEnd: 0, notes: 0 };
    for (let i = 0; i < runs; i++) {
      const s = run(score, p, random);
      for (const k of Object.keys(sum) as (keyof Stats)[]) sum[k] += s[k];
    }
    console.log(p.name.padEnd(30) + pct(sum.inStep, sum.notes).padStart(10) + pct(sum.ahead, sum.notes).padStart(9)
      + (sum.aheadJumps / runs).toFixed(2).padStart(19) + (sum.lost / runs).toFixed(2).padStart(15)
      + (sum.falseWrong / runs).toFixed(2).padStart(29) + pct(sum.reachedEnd, runs).padStart(14));
  }
  console.log();
}
