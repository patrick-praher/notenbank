import { Page } from '@playwright/test';

export const SCORE = '00000000-0000-4000-8000-000000000099';
const SCORE_FILE = '00000000-0000-4000-8000-000000000098';
const note = (step: string) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`;
/** one bar: C D E F */
const MELODY = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key>
<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
${['C', 'D', 'E', 'F'].map(note).join('')}</measure></part></score-partwise>`;

const bass = (step: string) => `<note><pitch><step>${step}</step><octave>2</octave></pitch><duration>2</duration><type>half</type><staff>2</staff></note>`;
/** one bar for piano: C D E F over A2 G2 */
const PIANO = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key>
<time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
${['C', 'D', 'E', 'F'].map(note).join('').replaceAll('</type></note>', '</type><staff>1</staff></note>')}<backup><duration>4</duration></backup>${['A', 'G'].map(bass).join('')}</measure></part></score-partwise>`;

/** A MusicXML piece "Tonleiter" (the recorded fixtures have none). Register before goto. */
export async function mockScore(page: Page, kind: 'melody' | 'piano' = 'melody'): Promise<void> {
  const MUSICXML = kind === 'piano' ? PIANO : MELODY;
  await page.context().route(`**/api/v1/pieces/${SCORE}`, (r) => r.fulfill({ json: {
    id: SCORE, title: 'Tonleiter', type: 'SHEET', favourite: false, artists: [], composers: [], genres: [], tags: [], instruments: [],
    files: [{ id: SCORE_FILE, filename: 'tonleiter.musicxml', mimeType: 'application/vnd.recordare.musicxml+xml', size: MUSICXML.length, sha256: 'x' }],
  } }));
  await page.context().route(`**/api/v1/pieces/${SCORE}/files/${SCORE_FILE}`, (r) => r.fulfill({ body: MUSICXML, contentType: 'application/vnd.recordare.musicxml+xml' }));
}
