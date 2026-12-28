import ExcelJS from 'exceljs';
import { ExcelJsCatalogCodec, parseCsv } from '../../../src/adapters/fileFormat/ExcelJsCatalogCodec';
import { InvalidFileError, ValidationError } from '../../../src/domain/entities/errors';
import { parseCatalogRow } from '../../../src/domain/services/catalogRow';
import { makeComponent } from '../../helpers/fakes';
import { ComponentCategory } from '../../../src/domain/entities/ComponentCategory';
import { ComponentType }     from '../../../src/domain/entities/ComponentType';

const codec = new ExcelJsCatalogCodec();
const HEADER = 'category;Type;name;description;price;isAvailable;widthMm;heightMm;depthMm;imageUrl';

const csv = (text: string) => Buffer.from(text, 'utf-8');

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Foglio1');
  rows.forEach((r) => sheet.addRow(r));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function headerErrors(file: Buffer, format: 'csv' | 'xlsx' = 'csv') {
  try {
    await codec.parse(file, format);
  } catch (e) {
    if (e instanceof ValidationError) return e.details.map((d) => d.reason);
    throw e;
  }
  throw new Error('expected ValidationError');
}

describe('parseCsv', () => {
  it('gestisce virgolette, virgolette raddoppiate, delimitatori e a capo nei campi', () => {
    expect(parseCsv('a;"b;c";"d ""e"""\r\n1;"due\nrighe";3\n', ';')).toEqual([
      ['a', 'b;c', 'd "e"'],
      ['1', 'due\nrighe', '3'],
    ]);
  });

  it('rifiuta un campo tra virgolette non chiuso', () => {
    expect(() => parseCsv('a;"b\n', ';')).toThrow(InvalidFileError);
  });
});

describe('ExcelJsCatalogCodec.parse — CSV', () => {
  it('legge un CSV con ";" e virgola decimale (Excel italiano), BOM incluso', async () => {
    const rows = await codec.parse(
      csv(`﻿${HEADER}\r\nTONDO;RIPIANO;Ripiano;"Legno; noce";19,90;true;800;20;300;\r\n`),
      'csv',
    );
    expect(rows).toEqual([{
      rowNumber: 2,
      values: {
        category: 'TONDO', Type: 'RIPIANO', name: 'Ripiano', description: 'Legno; noce', price: '19,90',
        isAvailable: 'true', widthMm: '800', heightMm: '20', depthMm: '300', imageUrl: '',
      },
    }]);
  });

  it('legge un CSV con "," e header in qualsiasi ordine e maiuscole/minuscole', async () => {
    const rows = await codec.parse(
      csv('NAME,PRICE,category,type,isavailable,widthmm,heightmm,depthmm\nPiedino,"3,50",TONDO,PIEDINO,1,0,120,0\n'),
      'csv',
    );
    expect(rows[0].values).toEqual({
      name: 'Piedino', price: '3,50', category: 'TONDO', Type: 'PIEDINO',
      isAvailable: '1', widthMm: '0', heightMm: '120', depthMm: '0',
    });
  });

  it('ignora le colonne legacy sku, version, compatibleWith', async () => {
    const rows = await codec.parse(
      csv(`sku;version;compatibleWith;${HEADER}\nX;3;TONDO;TONDO;RIPIANO;R;;1;true;1;1;1;\n`),
      'csv',
    );
    expect(Object.keys(rows[0].values)).not.toEqual(expect.arrayContaining(['sku']));
    expect(rows[0].values.category).toBe('TONDO');
  });

  it('422 su colonne sconosciute, duplicate o obbligatorie mancanti (tutte insieme)', async () => {
    const reasons = await headerErrors(csv('category;Type;name;name;prezzo;isAvailable;widthMm;heightMm\n'));
    expect(reasons).toEqual([
      'duplicate column "name"',
      'unknown column "prezzo"',
      'missing column "price"',
      'missing column "depthMm"',
    ]);
  });

  it('400 su file vuoto', async () => {
    await expect(codec.parse(csv('  \r\n'), 'csv')).rejects.toBeInstanceOf(InvalidFileError);
  });
});

describe('ExcelJsCatalogCodec.parse — XLSX', () => {
  it('legge il primo foglio con celle numeriche e booleane', async () => {
    const file = await xlsx([
      ['category', 'Type', 'name', 'price', 'isAvailable', 'widthMm', 'heightMm', 'depthMm'],
      ['QUADRO', 'MONTANTE', 'Montante', 12.5, true, 0, 300, 0],
    ]);
    const rows = await codec.parse(file, 'xlsx');
    expect(rows).toEqual([{
      rowNumber: 2,
      values: {
        category: 'QUADRO', Type: 'MONTANTE', name: 'Montante', price: 12.5,
        isAvailable: true, widthMm: 0, heightMm: 300, depthMm: 0,
      },
    }]);
  });

  it('usa il risultato delle formule', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Foglio1');
    sheet.addRow(['category', 'Type', 'name', 'price', 'isAvailable', 'widthMm', 'heightMm', 'depthMm']);
    sheet.addRow(['KUBE', 'PIEDINO', 'Piedino', { formula: '2+1', result: 3 }, true, 0, 40, 200]);
    const rows = await codec.parse(Buffer.from(await workbook.xlsx.writeBuffer()), 'xlsx');
    expect(rows[0].values.price).toBe(3);
  });

  it('ignora le righe vuote formattate fino in fondo al foglio', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Foglio1');
    sheet.addRow(HEADER.split(';'));
    sheet.getRow(3).values = ['KUBE', 'PIEDINO', 'Piedino', '-', 5, true, 0, 40, 200, ''];
    sheet.getRow(1_048_576).height = 12.8;

    const rows = await codec.parse(Buffer.from(await workbook.xlsx.writeBuffer()), 'xlsx');

    expect(rows.map((row) => row.rowNumber)).toEqual([3]);
  });

  it('400 su file che non è un xlsx', async () => {
    await expect(codec.parse(csv('non sono un xlsx'), 'xlsx')).rejects.toBeInstanceOf(InvalidFileError);
  });

  it('422 su header non valido', async () => {
    const reasons = await headerErrors(await xlsx([['category', 'colore']]), 'xlsx');
    expect(reasons).toContain('unknown column "colore"');
  });
});

describe('ExcelJsCatalogCodec.serialize', () => {
  const components = [
    makeComponent({
      sku: 'TONDO-SKU-RIPIANO-800x300', category: ComponentCategory.TONDO, Type: ComponentType.RIPIANO,
      name: 'Ripiano', description: 'Legno; "noce"', price: 1990, isAvailable: true, imageUrl: '',
      dimensions: { widthMm: 800, heightMm: 20, depthMm: 300 },
    }),
    makeComponent({
      id: 'c2', sku: 'TONDO-SKU-PIEDINO-120', category: ComponentCategory.TONDO, Type: ComponentType.PIEDINO,
      name: 'Piedino', description: '', price: 305, isAvailable: false, imageUrl: 'https://x/y.png',
      dimensions: { widthMm: 0, heightMm: 120, depthMm: 0 },
    }),
  ];

  it('CSV: BOM, ";" come delimitatore, prezzo in euro con virgola, niente SKU', async () => {
    const text = (await codec.serialize(components, 'csv')).toString('utf-8');
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.slice(1).split('\r\n')).toEqual([
      HEADER,
      'TONDO;RIPIANO;Ripiano;"Legno; ""noce""";19,90;true;800;20;300;',
      'TONDO;PIEDINO;Piedino;;3,05;false;0;120;0;https://x/y.png',
      '',
    ]);
  });

  it.each(['csv', 'xlsx'] as const)('round-trip %s: export -> parse -> stessi componenti', async (format) => {
    const rows = await codec.parse(await codec.serialize(components, format), format);
    const parsed = rows.map((r) => {
      const result = parseCatalogRow(r);
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      return result.value;
    });
    expect(parsed).toEqual(components.map((c, i) => ({
      rowNumber: i + 2, category: c.category, Type: c.Type, name: c.name, description: c.description,
      price: c.price, isAvailable: c.isAvailable, imageUrl: c.imageUrl, dimensions: c.dimensions,
    })));
  });
});
