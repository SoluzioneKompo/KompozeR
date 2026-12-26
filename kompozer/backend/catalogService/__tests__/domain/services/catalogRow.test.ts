import { parseCatalogRow, parseEuroToCents, isBlankRow } from '../../../src/domain/services/catalogRow';
import { RawCatalogRow } from '../../../src/domain/ports/CatalogFileCodec';
import { ComponentCategory } from '../../../src/domain/entities/ComponentCategory';
import { ComponentType }     from '../../../src/domain/entities/ComponentType';

function row(values: RawCatalogRow['values'], rowNumber = 2): RawCatalogRow {
  return {
    rowNumber,
    values: {
      category: 'TONDO', Type: 'RIPIANO', name: 'Ripiano', description: 'desc',
      price: '19,90', isAvailable: 'true', widthMm: '800', heightMm: '20', depthMm: '300',
      imageUrl: '', ...values,
    },
  };
}

function errorsOf(values: RawCatalogRow['values']) {
  const result = parseCatalogRow(row(values));
  if (result.ok) throw new Error('expected errors');
  return result.errors;
}

describe('parseEuroToCents', () => {
  it.each([
    ['19,90', 1990],
    ['19.90', 1990],
    ['19.9',  1990],
    ['19',    1900],
    ['0',     0],
    [' 7,05 ', 705],
    [19.9,    1990],
    [0.1,     10],
    [1234.56, 123456],
  ])('%p -> %p centesimi', (input, expected) => {
    expect(parseEuroToCents(input)).toBe(expected);
  });

  it.each([['-1'], [-1], ['1,999'], [1.999], ['abc'], [''], [null], ['1.234,50'], [Infinity]])(
    '%p non valido',
    (input) => {
      expect(parseEuroToCents(input as never)).toBeUndefined();
    },
  );
});

describe('parseCatalogRow', () => {
  it('normalizza una riga valida', () => {
    const result = parseCatalogRow(row({ category: 'tondo', Type: 'ripiano_bordo', name: '  Ripiano  ' }));
    expect(result).toEqual({
      ok: true,
      value: {
        rowNumber:   2,
        category:    ComponentCategory.TONDO,
        Type:        ComponentType.RIPIANO_BORDO,
        name:        'Ripiano',
        description: 'desc',
        price:       1990,
        isAvailable: true,
        imageUrl:    '',
        dimensions:  { widthMm: 800, heightMm: 20, depthMm: 300 },
      },
    });
  });

  it.each([
    ['true', true], ['TRUE', true], ['1', true], ['si', true], ['sì', true], ['vero', true], [true, true], [1, true],
    ['false', false], ['0', false], ['no', false], ['falso', false], [false, false], [0, false],
  ])('isAvailable %p -> %p', (input, expected) => {
    const result = parseCatalogRow(row({ isAvailable: input }));
    expect(result.ok && result.value.isAvailable).toBe(expected);
  });

  it('accetta valori numerici (celle xlsx)', () => {
    const result = parseCatalogRow(row({ price: 3.5, widthMm: 0, heightMm: 120, depthMm: 0 }));
    expect(result.ok && result.value.price).toBe(350);
    expect(result.ok && result.value.dimensions).toEqual({ widthMm: 0, heightMm: 120, depthMm: 0 });
  });

  it('description e imageUrl opzionali', () => {
    const result = parseCatalogRow(row({ description: null, imageUrl: undefined }));
    expect(result.ok && result.value.description).toBe('');
    expect(result.ok && result.value.imageUrl).toBe('');
  });

  it('raccoglie tutti gli errori della riga con riferimento alla cella', () => {
    const errors = errorsOf({
      category: 'TONDINO', Type: 'X', name: ' ', price: '1,999', isAvailable: 'forse',
      widthMm: '-1', heightMm: '12.5', depthMm: '',
    });
    expect(errors.map((e) => e.field)).toEqual([
      'row 2.category', 'row 2.Type', 'row 2.name', 'row 2.price', 'row 2.isAvailable',
      'row 2.widthMm', 'row 2.heightMm', 'row 2.depthMm',
    ]);
  });
});

describe('isBlankRow', () => {
  it('true se tutte le celle sono vuote', () => {
    expect(isBlankRow({ rowNumber: 5, values: { name: ' ', price: null, category: '' } })).toBe(true);
  });

  it('false se almeno una cella ha un valore', () => {
    expect(isBlankRow({ rowNumber: 5, values: { name: '', price: 0 } })).toBe(false);
  });
});
