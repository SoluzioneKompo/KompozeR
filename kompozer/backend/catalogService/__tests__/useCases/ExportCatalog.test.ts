import { ExportCatalog } from '../../src/useCases/ExportCatalog';
import { FakeComponentRepository, FakeClock, StubCatalogFileCodec, makeComponent } from '../helpers/fakes';
import { ComponentCategory } from '../../src/domain/entities/ComponentCategory';
import { ComponentType }     from '../../src/domain/entities/ComponentType';

function setup() {
  const repo  = new FakeComponentRepository();
  const codec = new StubCatalogFileCodec();
  const uc    = new ExportCatalog(repo, codec, new FakeClock(new Date('2025-06-01T23:30:00.000Z')));
  return { repo, codec, uc };
}

describe('ExportCatalog', () => {
  it('serializza tutto il catalogo ordinato per categoria, Type e dimensioni', async () => {
    const { repo, codec, uc } = setup();
    const dims = (widthMm: number, heightMm: number, depthMm: number) => ({ widthMm, heightMm, depthMm });
    await repo.save(makeComponent({ id: 'k', sku: 'k', category: ComponentCategory.KUBE,   Type: ComponentType.PIEDINO }));
    await repo.save(makeComponent({ id: 'r2', sku: 'r2', category: ComponentCategory.TONDO, Type: ComponentType.RIPIANO, dimensions: dims(1000, 20, 300) }));
    await repo.save(makeComponent({ id: 'r1', sku: 'r1', category: ComponentCategory.TONDO, Type: ComponentType.RIPIANO, dimensions: dims(800, 20, 300) }));
    await repo.save(makeComponent({ id: 'p',  sku: 'p',  category: ComponentCategory.TONDO, Type: ComponentType.PIEDINO }));
    await repo.save(makeComponent({ id: 'q',  sku: 'q',  category: ComponentCategory.QUADRO, Type: ComponentType.MONTANTE }));

    await uc.execute({ format: 'xlsx' });

    expect(codec.serialized[0].format).toBe('xlsx');
    expect(codec.serialized[0].components.map((c) => c.id)).toEqual(['p', 'r1', 'r2', 'q', 'k']);
  });

  it.each([
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['csv',  'text/csv; charset=utf-8'],
  ] as const)('%s: filename datato e content-type', async (format, contentType) => {
    const { uc } = setup();

    const result = await uc.execute({ format });

    expect(result.filename).toBe(`catalogo-2025-06-01.${format}`);
    expect(result.contentType).toBe(contentType);
    expect(result.file.toString()).toBe(`${format}:0`);
  });
});
