import { describe, expect, it } from 'vitest';
import { CatalogEntry } from '../api/model/catalogEntry';
import { CatalogSource } from '../api/model/catalogSource';
import { entryKey, groupBySource } from './find-music';

const { MUTOPIA, IMSLP } = CatalogSource;
const entry = (source: CatalogSource, id: string): CatalogEntry =>
  ({ source, id, title: id, url: `https://example.org/${id}`, importable: source === MUTOPIA });

describe('find music', () => {
  it('groups results by source in the order received', () => {
    const groups = groupBySource([entry(MUTOPIA, 'a'), entry(IMSLP, 'b'), entry(MUTOPIA, 'c')]);
    expect(groups.map((g) => g.name)).toEqual(['Mutopia Project', IMSLP]);
    expect(groups[0].entries.map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('leaves out sources without results', () => {
    expect(groupBySource([entry(IMSLP, 'x')]).map((g) => g.source)).toEqual([IMSLP]);
    expect(groupBySource([])).toEqual([]);
  });

  it('keys entries by source and id', () => {
    expect(entryKey(entry(MUTOPIA, 'Bach/air'))).toBe('MUTOPIA:Bach/air');
    expect(entryKey(entry(MUTOPIA, 'x'))).not.toBe(entryKey(entry(IMSLP, 'x')));
  });
});
