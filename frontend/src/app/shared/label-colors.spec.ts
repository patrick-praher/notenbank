import { AuroraColor } from '../api/model/auroraColor';
import { LabelColorKindEnum } from '../api/model/labelColor';
import { barBackground, colourIndex, pieceColours, withColour } from './label-colors';

const { GENRE, TAG } = LabelColorKindEnum;

describe('label colours', () => {
  const colours = [
    { kind: GENRE, name: 'Rock', color: AuroraColor.RED },
    { kind: TAG, name: 'Hochzeit', color: AuroraColor.YELLOW },
    { kind: TAG, name: 'Advent', color: AuroraColor.GREEN },
    { kind: TAG, name: 'Probe', color: AuroraColor.PURPLE },
    { kind: TAG, name: 'rock', color: AuroraColor.GREEN },
  ];
  const index = colourIndex(colours);

  it('takes genres first, then tags, each colour once and without case', () => {
    expect(pieceColours(index, { genres: ['ROCK'], tags: ['hochzeit', 'Rock'] })).toEqual([AuroraColor.RED, AuroraColor.YELLOW, AuroraColor.GREEN]);
    expect(pieceColours(index, { genres: ['Jazz'] })).toEqual([]);
  });

  it('shows at most three colours', () => {
    expect(pieceColours(index, { genres: ['Rock'], tags: ['Hochzeit', 'Advent', 'Probe'] })).toHaveLength(3);
  });

  it('paints one colour or equal stripes', () => {
    expect(barBackground([])).toBeNull();
    expect(barBackground([AuroraColor.RED])).toBe('#bf616a');
    expect(barBackground([AuroraColor.RED, AuroraColor.GREEN])).toBe('linear-gradient(to bottom, #bf616a 0% 50%, #a3be8c 50% 100%)');
  });

  it('sets, replaces and removes a colour', () => {
    let list = withColour([], GENRE, ' Pop ', AuroraColor.ORANGE);
    expect(list).toEqual([{ kind: GENRE, name: 'Pop', color: AuroraColor.ORANGE }]);
    list = withColour(list, GENRE, 'pop', AuroraColor.PURPLE);
    expect(list).toEqual([{ kind: GENRE, name: 'pop', color: AuroraColor.PURPLE }]);
    expect(withColour(list, GENRE, 'POP', null)).toEqual([]);
    expect(withColour(list, TAG, 'Pop', null)).toHaveLength(1); // a tag of the same name is another label
  });
});
