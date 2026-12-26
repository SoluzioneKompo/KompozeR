import { ReplaceCatalog } from '../../src/useCases/ReplaceCatalog';
import {
  FakeComponentRepository,
  FakeCatalogEventPublisher,
  FakeClock,
  FakeIdGenerator,
  StubCatalogFileCodec,
  makeComponent,
} from '../helpers/fakes';
import { RawCatalogRow } from '../../src/domain/ports/CatalogFileCodec';
import { ValidationError } from '../../src/domain/entities/errors';
import { ComponentCategory } from '../../src/domain/entities/ComponentCategory';
import { ComponentType }     from '../../src/domain/entities/ComponentType';

const NOW = new Date('2025-06-01T10:00:00.000Z');

/** Row describing the same component as `existingShelf()` (SKU TONDO-SKU-RIPIANO-800x300). */
function shelfRow(overrides: RawCatalogRow['values'] = {}, rowNumber = 2): RawCatalogRow {
  return {
    rowNumber,
    values: {
      category: 'TONDO', Type: 'RIPIANO', name: 'Ripiano 80cm', description: 'Ripiano in legno',
      price: '19,90', isAvailable: 'true', widthMm: 800, heightMm: 20, depthMm: 300, imageUrl: '',
      ...overrides,
    },
  };
}

function legRow(overrides: RawCatalogRow['values'] = {}, rowNumber = 3): RawCatalogRow {
  return {
    rowNumber,
    values: {
      category: 'TONDO', Type: 'PIEDINO', name: 'Piedino 120', description: '',
      price: 3, isAvailable: true, widthMm: 0, heightMm: 120, depthMm: 0, imageUrl: '',
      ...overrides,
    },
  };
}

function existingShelf() {
  return makeComponent({
    id: 'shelf-1', sku: 'TONDO-SKU-RIPIANO-800x300', name: 'Ripiano 80cm', description: 'Ripiano in legno',
    category: ComponentCategory.TONDO, Type: ComponentType.RIPIANO, price: 1990, isAvailable: true,
    imageUrl: '', dimensions: { widthMm: 800, heightMm: 20, depthMm: 300 }, version: 3,
  });
}

function setup(rows: RawCatalogRow[]) {
  const repo      = new FakeComponentRepository();
  const publisher = new FakeCatalogEventPublisher();
  const codec     = new StubCatalogFileCodec(rows);
  const uc = new ReplaceCatalog(
    repo, publisher, codec, new FakeClock(NOW), new FakeIdGenerator('comp'), new FakeIdGenerator('evt'),
  );
  const run = (dryRun = false) =>
    uc.execute({ file: Buffer.from(''), format: 'csv', dryRun, requestingUserId: 'admin-1' });
  return { repo, publisher, codec, run };
}

async function validationErrorOf(promise: Promise<unknown>): Promise<ValidationError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof ValidationError) return e;
    throw e;
  }
  throw new Error('expected ValidationError');
}

describe('ReplaceCatalog — esito', () => {
  it('crea i componenti nuovi con SKU generato, version 1 e timestamp correnti', async () => {
    const { repo, run } = setup([shelfRow(), legRow()]);

    const summary = await run();

    expect(summary).toEqual({
      dryRun: false,
      created: ['TONDO-SKU-RIPIANO-800x300', 'TONDO-SKU-PIEDINO-120'],
      updated: [], removed: [], unchanged: 0, total: 2,
    });
    const leg = await repo.findBySku('TONDO-SKU-PIEDINO-120');
    expect(leg).toMatchObject({ id: 'comp-002', price: 300, version: 1, createdAt: NOW, updatedAt: NOW });
  });

  it('aggiorna sul posto un SKU esistente: stesso id, version + 1, createdAt invariato', async () => {
    const { repo, run } = setup([shelfRow({ price: '24,50', name: 'Ripiano nuovo' })]);
    const before = existingShelf();
    await repo.save(before);

    const summary = await run();

    expect(summary.updated).toEqual(['TONDO-SKU-RIPIANO-800x300']);
    expect(repo.size()).toBe(1);
    expect(await repo.findById('shelf-1')).toMatchObject({
      price: 2450, name: 'Ripiano nuovo', version: 4, createdAt: before.createdAt, updatedAt: NOW,
    });
  });

  it('non riscrive i componenti invariati (version invariata)', async () => {
    const { repo, run } = setup([shelfRow()]);
    await repo.save(existingShelf());

    const summary = await run();

    expect(summary).toMatchObject({ created: [], updated: [], removed: [], unchanged: 1, total: 1 });
    expect(repo.replaceAllCalls[0].upserts).toHaveLength(0);
    expect((await repo.findById('shelf-1'))?.version).toBe(3);
  });

  it('rimuove gli SKU assenti dal file', async () => {
    const { repo, run } = setup([legRow()]);
    await repo.save(existingShelf());

    const summary = await run();

    expect(summary.removed).toEqual(['TONDO-SKU-RIPIANO-800x300']);
    expect(await repo.findById('shelf-1')).toBeNull();
    expect(repo.all().map((c) => c.sku)).toEqual(['TONDO-SKU-PIEDINO-120']);
  });

  it('cambio altezza di un ripiano: stesso SKU (w x d), quindi aggiornamento', async () => {
    const { repo, run } = setup([shelfRow({ heightMm: 25 })]);
    await repo.save(existingShelf());

    const summary = await run();

    expect(summary.updated).toEqual(['TONDO-SKU-RIPIANO-800x300']);
    expect((await repo.findById('shelf-1'))?.dimensions.heightMm).toBe(25);
  });

  it('cambio larghezza: SKU diverso, quindi rimozione + creazione', async () => {
    const { repo, run } = setup([shelfRow({ widthMm: 1000 })]);
    await repo.save(existingShelf());

    const summary = await run();

    expect(summary.created).toEqual(['TONDO-SKU-RIPIANO-1000x300']);
    expect(summary.removed).toEqual(['TONDO-SKU-RIPIANO-800x300']);
  });

  it('salta le righe completamente vuote', async () => {
    const blank: RawCatalogRow = { rowNumber: 3, values: { name: '', price: null } };
    const { run } = setup([shelfRow(), blank]);

    const summary = await run();

    expect(summary.total).toBe(1);
  });
});

describe('ReplaceCatalog — validazione tutto-o-niente', () => {
  it('422 con tutti gli errori di tutte le righe e nessuna scrittura', async () => {
    const { repo, run } = setup([
      shelfRow({ price: '-3' }, 2),
      legRow({ category: 'TONDINO', name: '' }, 3),
    ]);
    await repo.save(existingShelf());

    const err = await validationErrorOf(run());

    expect(err.details.map((d) => d.field)).toEqual(['row 2.price', 'row 3.category', 'row 3.name']);
    expect(repo.replaceAllCalls).toHaveLength(0);
    expect(await repo.findById('shelf-1')).not.toBeNull();
  });

  it('422 su righe duplicate (stesso category/Type/dimensioni)', async () => {
    const { run } = setup([shelfRow({}, 2), shelfRow({ name: 'Altro nome' }, 7)]);

    const err = await validationErrorOf(run());

    expect(err.details).toEqual([
      { field: 'row 7', reason: expect.stringContaining('duplicate of row 2') },
    ]);
  });

  it('422 se il file non contiene componenti', async () => {
    const { repo, run } = setup([{ rowNumber: 2, values: {} }]);
    await repo.save(existingShelf());

    const err = await validationErrorOf(run());

    expect(err.details).toEqual([{ field: 'file', reason: 'contains no components' }]);
    expect(repo.size()).toBe(1);
  });
});

describe('ReplaceCatalog — dry run', () => {
  it('calcola il riepilogo senza scrivere né pubblicare', async () => {
    const { repo, publisher, run } = setup([shelfRow({ price: '30' }), legRow()]);
    await repo.save(existingShelf());

    const summary = await run(true);

    expect(summary).toEqual({
      dryRun: true,
      created: ['TONDO-SKU-PIEDINO-120'], updated: ['TONDO-SKU-RIPIANO-800x300'],
      removed: [], unchanged: 0, total: 2,
    });
    expect(repo.replaceAllCalls).toHaveLength(0);
    expect((await repo.findById('shelf-1'))?.price).toBe(1990);
    expect(publisher.published).toHaveLength(0);
  });
});

describe('ReplaceCatalog — [DS] eventi', () => {
  it('PRICE_CHANGED e AVAILABILITY_CHANGED sui componenti aggiornati', async () => {
    const { repo, publisher, run } = setup([shelfRow({ price: '25', isAvailable: 'no' })]);
    await repo.save(existingShelf());

    await run();

    expect(publisher.published).toEqual([
      expect.objectContaining({
        type: 'PRICE_CHANGED', componentId: 'shelf-1', sku: 'TONDO-SKU-RIPIANO-800x300',
        oldPrice: 1990, newPrice: 2500, changedBy: 'admin-1', occurredAt: NOW,
      }),
      expect.objectContaining({ type: 'AVAILABILITY_CHANGED', oldIsAvailable: true, newIsAvailable: false }),
    ]);
  });

  it('nessun evento se cambiano solo campi descrittivi', async () => {
    const { repo, publisher, run } = setup([shelfRow({ description: 'nuova descrizione' })]);
    await repo.save(existingShelf());

    await run();

    expect(publisher.published).toHaveLength(0);
  });

  it('AVAILABILITY_CHANGED true->false per i rimossi che erano disponibili', async () => {
    const { repo, publisher, run } = setup([legRow()]);
    await repo.save(existingShelf());
    await repo.save(makeComponent({ id: 'gone-unavailable', sku: 'TONDO-SKU-MENSOLA-500x200', isAvailable: false }));

    await run();

    expect(publisher.published).toEqual([
      expect.objectContaining({
        type: 'AVAILABILITY_CHANGED', componentId: 'shelf-1', oldIsAvailable: true, newIsAvailable: false,
      }),
    ]);
  });

  it('nessun evento per i componenti creati', async () => {
    const { publisher, run } = setup([shelfRow(), legRow()]);

    await run();

    expect(publisher.published).toHaveLength(0);
  });
});
