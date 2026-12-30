// Builds the MusicXML test library in quality/scores/ (public domain tunes or invented music) and
// quality/scores/library.json: for each score the bars in playback order and their lengths, written
// down by hand here (not computed) so the e2e test checks how the app plays them.
//
//   node scripts/score-library/build.mjs
//
// Notes in a voice: "C5/8" (step, alter #/b, octave, /length: 1 2 4 8 16, "." dotted),
// "r/4" rest, "C4+E4+G4/2" chord, "~" after a note ties it to the next, "g" before a note makes it
// a grace note, "[3 C5/8 D5/8 E5/8]" triplet, "x" before a note: unpitched (drums),
// "t6:3/4" TAB string 6 fret 3, "'word" after a note: lyric, "h:Am7" chord symbol before a note.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../quality/scores');
const DIV = 12; // divisions per quarter: eighth 6, triplet eighth 4, 16th 3
const TYPES = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th' };
const TUNING = ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']; // guitar strings 1–6
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const midiOf = (p) => { const m = /^([A-G])([#b]?)(\d)$/.exec(p); return 12 * (+m[3] + 1) + STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
const pitchOf = (midi) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

function pitchXml(p, unpitched) {
  const m = /^([A-G])([#b]?)(\d)$/.exec(p);
  if (!m) throw new Error(`bad pitch ${p}`);
  if (unpitched) return `<unpitched><display-step>${m[1]}</display-step><display-octave>${m[3]}</display-octave></unpitched>`;
  const alter = m[2] === '#' ? '<alter>1</alter>' : m[2] === 'b' ? '<alter>-1</alter>' : '';
  return `<pitch><step>${m[1]}</step>${alter}<octave>${m[3]}</octave></pitch>`;
}

function harmonyXml(name) {
  const m = /^([A-G])([#b]?)(.*)$/.exec(name);
  const kind = { m: 'minor', 7: 'dominant', m7: 'minor-seventh', maj7: 'major-seventh', '': 'major' }[m[3]] ?? 'major';
  const alter = m[2] === '#' ? '<root-alter>1</root-alter>' : m[2] === 'b' ? '<root-alter>-1</root-alter>' : '';
  return `<harmony><root><root-step>${m[1]}</root-step>${alter}</root><kind>${kind}</kind></harmony>`;
}

/** One voice of a measure as XML, and its length in divisions. */
/** voices whose last note was tied to the next one (also over the bar line) */
const tied = new Set();

function voiceXml(text, voice, staff, key) {
  let xml = '';
  let length = 0;
  let tuplet = 0;
  for (let token of text.trim().split(/\s+/).filter(Boolean)) {
    if (token.startsWith('h:')) { xml += harmonyXml(token.slice(2)); continue; }
    if (token === '[3') { tuplet = 3; continue; }
    let close = false;
    if (token.endsWith(']')) { close = true; token = token.slice(0, -1); }
    let lyric = '';
    if (token.includes("'")) [token, lyric] = token.split("'");
    const grace = token.startsWith('g');
    if (grace) token = token.slice(1);
    const unpitched = token.startsWith('x');
    if (unpitched) token = token.slice(1);
    const tie = token.endsWith('~');
    if (tie) token = token.slice(0, -1);
    const [what, len] = token.split('/');
    const dotted = len.endsWith('.');
    const base = parseInt(len, 10);
    let dur = (4 * DIV) / base;
    if (dotted) dur *= 1.5;
    if (tuplet) dur = (dur * 2) / 3;
    const extra = `<voice>${voice}</voice><type>${TYPES[base]}</type>${dotted ? '<dot/>' : ''}`
      + (tuplet ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : '')
      + `<staff>${staff}</staff>`;
    const pitches = what === 'r' ? [null] : what.split('+');
    const stop = !grace && tied.has(key);
    if (!grace) { if (tie) tied.add(key); else tied.delete(key); }
    pitches.forEach((written, i) => {
      const tab = written && /^t(\d):(\d+)$/.exec(written);
      const p = tab ? pitchOf(midiOf(TUNING[+tab[1] - 1]) + +tab[2]) : written;
      const notations = [stop ? '<tied type="stop"/>' : '', tie ? '<tied type="start"/>' : '', tab ? `<technical><string>${tab[1]}</string><fret>${tab[2]}</fret></technical>` : ''].join('');
      xml += '<note>' + (grace ? '<grace/>' : '') + (i ? '<chord/>' : '')
        + (p ? pitchXml(p, unpitched) : '<rest/>')
        + (grace ? '' : `<duration>${dur}</duration>`) + (stop ? '<tie type="stop"/>' : '') + (tie ? '<tie type="start"/>' : '')
        + extra + (notations ? `<notations>${notations}</notations>` : '')
        + (lyric && !i ? `<lyric><syllabic>single</syllabic><text>${lyric}</text></lyric>` : '') + '</note>';
    });
    if (!grace) length += dur;
    if (close) tuplet = 0;
  }
  return { xml, length };
}

const direction = (inner, sound = '', placement = 'above') =>
  `<direction placement="${placement}"><direction-type>${inner}</direction-type>${sound}</direction>`;
const words = (w) => `<words>${w}</words>`;

/** A part: staves = [{clef}], measures = [{voices: [[staff, text], ...], ...options}] */
function partXml(id, part) {
  let xml = `<part id="${id}">`;
  part.measures.forEach((m, i) => {
    xml += `<measure number="${m.number ?? i + 1}"${m.implicit ? ' implicit="yes"' : ''}>`;
    if (m.repeatStart || m.endingStart) {
      xml += '<barline location="left">' + (m.repeatStart ? '<bar-style>heavy-light</bar-style><repeat direction="forward"/>' : '')
        + (m.endingStart ? `<ending number="${m.endingStart}" type="start"/>` : '') + '</barline>';
    }
    const attributes = [];
    if (i === 0) attributes.push(`<divisions>${DIV}</divisions>`);
    if (m.key !== undefined || i === 0) attributes.push(`<key><fifths>${m.key ?? part.key ?? 0}</fifths></key>`);
    if (m.time || i === 0) { const [b, t] = (m.time ?? part.time).split('/'); attributes.push(`<time><beats>${b}</beats><beat-type>${t}</beat-type></time>`); }
    if (i === 0) {
      if (part.staves.length > 1) attributes.push(`<staves>${part.staves.length}</staves>`);
      part.staves.forEach((clef, s) => {
        const n = part.staves.length > 1 ? ` number="${s + 1}"` : '';
        const [sign, line] = { G: ['G', 2], F: ['F', 4], C: ['C', 3], perc: ['percussion', 2], TAB: ['TAB', 5] }[clef];
        attributes.push(`<clef${n}><sign>${sign}</sign><line>${line}</line></clef>`);
        if (clef === 'TAB') attributes.push(`<staff-details${n}><staff-lines>6</staff-lines>${TUNING.slice().reverse().map((p, k) => `<staff-tuning line="${k + 1}"><tuning-step>${p[0]}</tuning-step><tuning-octave>${p[1]}</tuning-octave></staff-tuning>`).join('')}</staff-details>`);
      });
    }
    if (attributes.length) xml += `<attributes>${attributes.join('')}</attributes>`;
    if (i === 0 && part.tempo) xml += direction(`<metronome><beat-unit>quarter</beat-unit><per-minute>${part.tempo}</per-minute></metronome>`, `<sound tempo="${part.tempo}"/>`);
    if (m.segno) xml += direction('<segno/>', '<sound segno="s1"/>');
    if (m.coda) xml += direction('<coda/>', '<sound coda="c1"/>');
    if (m.text) xml += direction(words(m.text));
    m.voices.forEach(([staff, text], v) => {
      const { xml: notes, length } = voiceXml(text, v + 1, staff, `${id}-${v}`);
      if (v) xml += `<backup><duration>${m.voices[v - 1].length}</duration></backup>`;
      m.voices[v].length = length;
      xml += notes;
    });
    if (m.fine) xml += direction(words('Fine'), '<sound fine="yes"/>', 'below');
    if (m.dc) xml += direction(words('D.C. al Fine'), '<sound dacapo="yes"/>', 'below');
    if (m.ds) xml += direction(words('D.S. al Coda'), '<sound dalsegno="s1"/>', 'below');
    if (m.toCoda) xml += direction(words('To Coda'), '<sound tocoda="c1"/>');
    if (m.repeatEnd || m.endingStop || m.final) {
      xml += '<barline location="right">' + `<bar-style>${m.final ? 'light-heavy' : m.repeatEnd ? 'light-heavy' : 'regular'}</bar-style>`
        + (m.endingStop ? `<ending number="${m.endingStop}" type="${m.endingDiscontinue ? 'discontinue' : 'stop'}"/>` : '')
        + (m.repeatEnd ? `<repeat direction="backward"${m.times ? ` times="${m.times}"` : ''}/>` : '') + '</barline>';
    }
    xml += '</measure>';
  });
  return xml + '</part>';
}

function scoreXml(title, parts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${title}</work-title></work>
<part-list>${parts.map((p, i) => `<score-part id="P${i + 1}"><part-name>${p.name}</part-name>${p.drums ? '<score-instrument id="P1-I1"><instrument-name>Drums</instrument-name></score-instrument>' : ''}</score-part>`).join('')}</part-list>
${parts.map((p, i) => partXml(`P${i + 1}`, p)).join('\n')}
</score-partwise>
`;
}

/** helper: one-voice measures for one staff */
const bars = (staff, ...texts) => texts.map((t) => ({ voices: [[staff, t]] }));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const LIBRARY = [];
function add(file, title, genre, parts, order, barLength, notes) {
  writeFileSync(join(OUT, file), scoreXml(title, parts));
  const lengths = typeof barLength === 'function' ? order.map(barLength) : Array.isArray(barLength) ? order.map((m) => barLength[m]) : order.map(() => barLength);
  LIBRARY.push({ file, title, genre, notes, order, lengths });
}

mkdirSync(OUT, { recursive: true });

// 1. Folk song, plain 4/4 melody with lyrics (traditional, public domain)
add('folk-song.musicxml', 'Kuckuck (Volkslied)', 'folk', [{
  name: 'Gesang', staves: ['G'], time: '3/4', key: 1, measures: bars(1,
    "G4/2.'Ku", "E4/2.'ckuck", "G4/2.'Ku", "E4/2.'ckuck", "D4/4'ruft's E4/4'aus D4/4'dem",
    "C4/2'Wal- r/4", "D4/4'Las- E4/4'set F#4/4'uns", "G4/2.'singen"),
}], range(0, 7), 0.75, 'one voice, lyrics, key G');

// 2. Waltz: pickup, repeat with first and second ending, piano
const waltzRight = ['E5/4', 'A5/8 B5/8 C6/4 C6/4', 'D6/8 E6/8 F6/2', 'gE6/16 gF6/16 E6/8 D#6/8 E6/2', 'B5/8 C6/8 D6/4 B5/4', 'A5/2.', 'C6/4 B5/4 A5/4', 'A5/2.'];
const waltzLeft = ['r/4', 'A2/4 C4+E4/4 C4+E4/4', 'D3/4 D4+F4/4 D4+F4/4', 'C3/4 C4+E4/4 C4+E4/4', 'E3/4 D4+G#4/4 D4+G#4/4', 'A2/4 C4+E4/4 C4+E4/4', 'E3/4 D4+G#4/4 D4+G#4/4', 'A2/4 C4+E4/4 r/4'];
const waltz = waltzRight.map((r, i) => ({ voices: [[1, r], [2, waltzLeft[i]]], number: i === 0 ? 0 : undefined, implicit: i === 0 }));
waltz[1].repeatStart = true;
Object.assign(waltz[6], { endingStart: '1', endingStop: '1', repeatEnd: true });
Object.assign(waltz[7], { endingStart: '2', endingStop: '2', final: true });
add('waltz-endings.musicxml', 'Walzer mit Wiederholung', 'classical', [{ name: 'Klavier', staves: ['G', 'F'], time: '3/4', measures: waltz }],
  [0, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 7], (m) => (m === 0 ? 0.25 : 0.75), 'pickup bar, grace notes, volta 1/2, piano two staves');

// 3. Jig in 6/8: |: A :||: B :| (invented)
const jig = bars(1, 'D5/8 E5/8 F#5/8 G5/4 E5/8', 'D5/8 B4/8 A4/8 B4/4.', 'D5/8 E5/8 F#5/8 A5/4 F#5/8', 'E5/4. D5/4.',
  'A5/8 B5/8 A5/8 F#5/4 D5/8', 'E5/8 F#5/8 E5/8 C#5/4 A4/8', 'A5/8 B5/8 A5/8 F#5/8 E5/8 C#5/8', 'D5/4. D5/4.');
Object.assign(jig[0], { repeatStart: true });
Object.assign(jig[3], { repeatEnd: true });
Object.assign(jig[4], { repeatStart: true });
Object.assign(jig[7], { repeatEnd: true });
add('jig-repeats.musicxml', 'Jig in D', 'folk', [{ name: 'Flöte', staves: ['G'], time: '6/8', key: 2, measures: jig }],
  [0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 6, 7, 4, 5, 6, 7], 0.75, '6/8, two repeated halves');

// 4. Minuet with D.C. al Fine (invented, in the style of a minuet and trio)
const minuet = bars(1, 'G4/4 B4/4 D5/4', 'C5/4 A4/4 F#4/4', 'G4/4 D4/4 B3/4', 'G4/2.', 'E5/4 D5/4 C5/4', 'B4/4 A4/4 G4/4', 'F#4/4 A4/4 D4/4', 'D4/2.');
Object.assign(minuet[3], { fine: true, final: true });
Object.assign(minuet[7], { dc: true, final: true });
add('minuet-dc-al-fine.musicxml', 'Menuett (D.C. al Fine)', 'classical', [{ name: 'Violine', staves: ['G'], time: '3/4', key: 1, measures: minuet }],
  [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3], 0.75, 'D.C. al Fine');

// 5. March with segno, D.S. al Coda and coda (invented)
const march = bars(1, 'C5/4 E5/4 G5/4 E5/4', 'F5/4 D5/4 B4/2', 'C5/4 C5/8 D5/8 E5/4 C5/4', 'G4/2 r/2', 'A4/4 B4/4 C5/2', 'D5/4 E5/4 F5/2', 'E5/4 D5/4 C5/4 B4/4', 'C5/1');
Object.assign(march[2], { segno: true });
Object.assign(march[3], { toCoda: true });
Object.assign(march[5], { ds: true, final: true });
Object.assign(march[6], { coda: true });
Object.assign(march[7], { final: true });
add('march-ds-al-coda.musicxml', 'Marsch (D.S. al Coda)', 'march', [{ name: 'Trompete', staves: ['G'], time: '4/4', tempo: 112, measures: march }],
  [0, 1, 2, 3, 4, 5, 2, 3, 6, 7], 1, 'segno, D.S. al Coda, coda');

// 6. Piano piece: ties over the bar line, triplets, two voices in the right hand, rests (invented)
const pianoRight = ['C5/4 E5/4 G5/2~', 'G5/4 [3 F5/8 E5/8 D5/8] C5/2', 'E5/8 F5/8 G5/8 A5/8 G5/4 E5/4', 'C5/1'];
const pianoInner = ['r/2 E4+G4/2', 'F4/2 E4/2', 'C4/2 C4/2', 'E4+G4/1'];
const pianoLeft = ['C3/2 G3/2', 'G2/2 C3/2', 'F2/4 r/4 G2/2', 'C2+C3/1'];
add('piano-ties-triplets.musicxml', 'Etüde', 'piano', [{
  name: 'Klavier', staves: ['G', 'F'], time: '4/4', measures: pianoRight.map((r, i) => ({ voices: [[1, r], [1, pianoInner[i]], [2, pianoLeft[i]]] })),
}], range(0, 3), 1, 'tie into the next bar, triplets, two voices per staff');

// 7. Choir SATB, chorale style (harmonisation of a traditional tune)
const sop = ['G4/4 G4/4 A4/4 B4/4', 'C5/2 B4/2', 'A4/4 A4/4 G4/4 F#4/4', 'G4/1'];
const alt = ['D4/4 D4/4 F#4/4 G4/4', 'G4/2 G4/2', 'E4/4 F#4/4 D4/4 D4/4', 'D4/1'];
const ten = ['B3/4 B3/4 D4/4 D4/4', 'E4/2 D4/2', 'C4/4 C4/4 B3/4 A3/4', 'B3/1'];
const bas = ['G3/4 G3/4 D3/4 G3/4', 'C3/2 G3/2', 'C3/4 A2/4 D3/4 D3/4', 'G2/1'];
const choir = sop.map((s, i) => ({ voices: [[1, s], [1, alt[i]], [2, ten[i]], [2, bas[i]]] }));
Object.assign(choir[3], { repeatEnd: true });
add('choir-satb.musicxml', 'Choral', 'choir', [{ name: 'Chor', staves: ['G', 'F'], time: '4/4', key: 1, measures: choir }],
  [0, 1, 2, 3, 0, 1, 2, 3], 1, 'four voices on two staves, whole piece repeated');

// 8. Lead sheet: chord symbols, lyrics, syncopation, ties (invented)
add('lead-sheet.musicxml', 'Lead Sheet', 'pop', [{
  name: 'Gesang', staves: ['G'], time: '4/4', tempo: 96, measures: bars(1,
    "h:C r/8 E4/8'I G4/8'walk G4/8'a- G4/4~'long G4/4", "h:Am A4/4.'the C5/8'old A4/2'road",
    "h:F r/8 F4/8'and A4/8'the C5/8'stars h:G7 B4/4.'are D5/8'bright", "h:C C5/1'tonight"),
}], range(0, 3), 1, 'chord symbols, lyrics, syncopation');

// 9. String quartet: four parts (invented)
const quartet = [
  { name: 'Violine I', staves: ['G'], time: '2/4', key: -1, measures: bars(1, 'F5/8 A5/8 C6/8 A5/8', 'Bb5/4 G5/4', 'A5/8 F5/8 C5/8 E5/8', 'F5/2') },
  { name: 'Violine II', staves: ['G'], time: '2/4', key: -1, measures: bars(1, 'C5/4 F5/4', 'D5/4 E5/4', 'C5/4 Bb4/4', 'A4/2') },
  { name: 'Viola', staves: ['C'], time: '2/4', key: -1, measures: bars(1, 'A4/4 C5/4', 'Bb4/4 C5/4', 'F4/4 G4/4', 'F4/2') },
  { name: 'Violoncello', staves: ['F'], time: '2/4', key: -1, measures: bars(1, 'F3/4 F2/4', 'G2/4 C3/4', 'F2/4 C3/4', 'F2/2') },
];
add('string-quartet.musicxml', 'Streichquartett', 'chamber', quartet, range(0, 3), 0.5, 'four parts, alto clef, 2/4');

// 10. Changing time signatures and a key change, 16ths (invented)
const meter = bars(1, 'C5/4 D5/4 E5/4 F5/4', 'G5/4 E5/4 C5/4', 'D5/8 E5/8 F5/8 G5/8 A5/8', 'B4/16 C5/16 D5/16 E5/16 F5/4 D5/4 B4/4', 'C5/2.');
meter[1].time = '3/4';
meter[2].time = '5/8';
meter[3].time = '4/4';
meter[4].time = '3/4';
meter[3].key = -2;
add('changing-meter.musicxml', 'Taktwechsel', 'modern', [{ name: 'Klarinette', staves: ['G'], time: '4/4', measures: meter }],
  range(0, 4), [1, 0.75, 0.625, 1, 0.75], 'meter 4/4 3/4 5/8 4/4 3/4, key change, 16ths');

// 11. Rests: whole-bar rests between phrases (invented)
add('rests.musicxml', 'Pausen', 'band', [{ name: 'Posaune', staves: ['F'], time: '4/4', measures: bars(1, 'C3/2 G3/2', 'r/1', 'r/1', 'E3/4 F3/4 G3/2', 'r/2 C3/2', 'C3/1') }],
  range(0, 5), 1, 'whole-bar rests (the cursor still has to wait there)');

// 12. Drums: unpitched notes on a percussion staff (invented)
add('drums.musicxml', 'Schlagzeug', 'drums', [{
  name: 'Schlagzeug', drums: true, staves: ['perc'], time: '4/4', measures: [
    { voices: [[1, 'xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8'], [1, 'xF4/4 xC5/4 xF4/4 xC5/4']] },
    { voices: [[1, 'xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8 xG5/8'], [1, 'xF4/4 xC5/4 xF4/8 xF4/8 xC5/4']] },
    { voices: [[1, 'xA5/1'], [1, 'xF4/1']], final: true },
  ],
}], range(0, 2), 1, 'percussion clef, unpitched notes, two voices');

// 13. Guitar TAB (invented)
add('guitar-tab.musicxml', 'Gitarre (Tabulatur)', 'guitar', [{
  name: 'Gitarre', staves: ['TAB'], time: '4/4', measures: bars(1, 't5:3/8 t4:2/8 t3:0/8 t2:1/8 t1:0/8 t2:1/8 t3:0/8 t4:2/8', 't6:3/8 t5:2/8 t4:0/8 t3:0/8 t2:0/8 t1:3/8 t2:0/8 t3:0/8', 't6:0+t5:2+t4:2/1'),
}], range(0, 2), 1, 'TAB staff with string and fret');

// 14. Repeat played three times (invented)
const thrice = bars(1, 'E4/4 G4/4 C5/2', 'B4/4 G4/4 D4/2', 'C4/1');
Object.assign(thrice[0], { repeatStart: true });
Object.assign(thrice[1], { repeatEnd: true, times: 3 });
add('repeat-three-times.musicxml', 'Dreimal', 'pop', [{ name: 'Gitarre', staves: ['G'], time: '4/4', measures: thrice }],
  [0, 1, 0, 1, 0, 1, 2], 1, 'repeat times="3"');

writeFileSync(join(OUT, 'library.json'), JSON.stringify(LIBRARY, null, 1) + '\n');
console.log(`${LIBRARY.length} scores in ${OUT}`);
