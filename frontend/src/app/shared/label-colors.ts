import { AuroraColor } from '../api/model/auroraColor';
import { LabelColor, LabelColorKindEnum } from '../api/model/labelColor';

/** The Aurora colours of the Nord theme (nordtheme.com), in the order they are offered */
export const AURORA: readonly { color: AuroraColor; css: string; name: string }[] = [
  { color: AuroraColor.RED, css: '#bf616a', name: $localize`Rot` },
  { color: AuroraColor.ORANGE, css: '#d08770', name: $localize`Orange` },
  { color: AuroraColor.YELLOW, css: '#ebcb8b', name: $localize`Gelb` },
  { color: AuroraColor.GREEN, css: '#a3be8c', name: $localize`Grün` },
  { color: AuroraColor.PURPLE, css: '#b48ead', name: $localize`Lila` },
];

const CSS = new Map(AURORA.map((a) => [a.color, a.css]));
/** at most this many colours share one bar */
const MAX_BAR = 3;

const key = (kind: LabelColorKindEnum, name: string) => `${kind}:${name.trim().toLowerCase()}`;

/** Finds the colour of a genre or tag fast; names are compared without case. */
export function colourIndex(colours: readonly LabelColor[]): Map<string, AuroraColor> {
  return new Map(colours.map((c) => [key(c.kind, c.name), c.color]));
}

export function colourOf(index: Map<string, AuroraColor>, kind: LabelColorKindEnum, name: string): AuroraColor | undefined {
  return index.get(key(kind, name));
}

/** The colours of a piece: its genres first, then its tags; each colour once, at most three. */
export function pieceColours(index: Map<string, AuroraColor>, p: { genres?: string[]; tags?: string[] }): AuroraColor[] {
  const found: AuroraColor[] = [];
  const add = (c: AuroraColor | undefined) => { if (c && !found.includes(c)) found.push(c); };
  (p.genres ?? []).forEach((g) => add(index.get(key(LabelColorKindEnum.GENRE, g))));
  (p.tags ?? []).forEach((t) => add(index.get(key(LabelColorKindEnum.TAG, t))));
  return found.slice(0, MAX_BAR);
}

/** CSS background of the bar: one colour, or equal stripes from top to bottom; null without colours. */
export function barBackground(colours: readonly AuroraColor[]): string | null {
  if (!colours.length) return null;
  if (colours.length === 1) return CSS.get(colours[0])!;
  const step = 100 / colours.length;
  const stops = colours.map((c, i) => `${CSS.get(c)} ${i * step}% ${(i + 1) * step}%`);
  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}

/** Sets, changes or (with null) removes the colour of a genre or tag. */
export function withColour(colours: readonly LabelColor[], kind: LabelColorKindEnum, name: string, color: AuroraColor | null): LabelColor[] {
  const rest = colours.filter((c) => key(c.kind, c.name) !== key(kind, name));
  return color ? [...rest, { kind, name: name.trim(), color }] : rest;
}
