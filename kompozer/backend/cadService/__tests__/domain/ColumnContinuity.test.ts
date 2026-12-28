import { findGapColumnIndexes } from '../../src/domain/services/ColumnContinuity';

function gapsFor(levels: number[][]): number[] {
  return findGapColumnIndexes(
    { columnCount: levels.length, columns: levels.map((_, index) => ({ index, shelfWidthMm: 800 })) },
    levels.map((levelsMm, columnIndex) => ({ columnIndex, levelsMm, shelfThicknessMm: 20 })),
  );
}

describe('findGapColumnIndexes', () => {
  it('accepts filled columns and empty columns at either end', () => {
    expect(gapsFor([[80], [180]])).toEqual([]);
    expect(gapsFor([[80], [180], []])).toEqual([]);
    expect(gapsFor([[], [80], [180]])).toEqual([]);
    expect(gapsFor([[], [80], []])).toEqual([]);
  });

  it('reports every empty column enclosed between filled ones', () => {
    expect(gapsFor([[80], [], [80]])).toEqual([1]);
    expect(gapsFor([[], [80], [], [], [80], []])).toEqual([2, 3]);
  });

  it('reports nothing when there is no design or no plan', () => {
    expect(gapsFor([[], []])).toEqual([]);
    expect(findGapColumnIndexes(null, [])).toEqual([]);
  });

  it('treats a column with no design entry as empty', () => {
    const plan = { columnCount: 3, columns: [0, 1, 2].map((index) => ({ index, shelfWidthMm: 800 })) };
    const designs = [0, 2].map((columnIndex) => ({ columnIndex, levelsMm: [80], shelfThicknessMm: 20 }));
    expect(findGapColumnIndexes(plan, designs)).toEqual([1]);
  });
});
