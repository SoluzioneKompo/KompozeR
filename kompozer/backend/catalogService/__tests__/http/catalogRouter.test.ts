import request from 'supertest';
import express  from 'express';
import { buildCatalogRouter } from '../../src/adapters/http/catalogRouter';
import { errorMiddleware }    from '../../src/adapters/http/errorMiddleware';
import {
  FakeComponentRepository,
  FakeCatalogEventPublisher,
  FakeClock,
  FakeIdGenerator,
  makeComponent,
} from '../helpers/fakes';
import { ListComponents }    from '../../src/useCases/ListComponents';
import { GetComponent }      from '../../src/useCases/GetComponent';
import { CreateComponent }   from '../../src/useCases/CreateComponent';
import { UpdateComponent }   from '../../src/useCases/UpdateComponent';
import { DeleteComponent }   from '../../src/useCases/DeleteComponent';
import { ReplaceCatalog }    from '../../src/useCases/ReplaceCatalog';
import { ExportCatalog }     from '../../src/useCases/ExportCatalog';
import { ExcelJsCatalogCodec } from '../../src/adapters/fileFormat/ExcelJsCatalogCodec';
import { ComponentCategory } from '../../src/domain/entities/ComponentCategory';
import { ComponentType }     from '../../src/domain/entities/ComponentType';

// ─── Builder ─────────────────────────────────────────────────────────────────

function buildApp() {
  const repo      = new FakeComponentRepository();
  const publisher = new FakeCatalogEventPublisher();
  const clock     = new FakeClock();
  const idGen     = new FakeIdGenerator('comp');
  const eventIdGen = new FakeIdGenerator('evt');
  const fileCodec = new ExcelJsCatalogCodec();

  const listComponents  = new ListComponents(repo);
  const getComponent    = new GetComponent(repo);
  const createComponent = new CreateComponent(repo, clock, idGen);
  const updateComponent = new UpdateComponent(repo, publisher, clock, eventIdGen);
  const deleteComponent = new DeleteComponent(repo);
  const replaceCatalog  = new ReplaceCatalog(repo, publisher, fileCodec, clock, idGen, eventIdGen);
  const exportCatalog   = new ExportCatalog(repo, fileCodec, clock);

  const app = express();
  app.use(express.json());
  app.use('/catalog', buildCatalogRouter({
    listComponents,
    getComponent,
    createComponent,
    updateComponent,
    deleteComponent,
    replaceCatalog,
    exportCatalog,
  }));
  app.use(errorMiddleware);

  return { app, repo, publisher };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

const VALID_BODY = {
  name:           'Ripiano 80cm',
  description:    'Ripiano in legno',
  category:       ComponentCategory.TONDO,
  Type:           ComponentType.RIPIANO,
  price:          1990,
  isAvailable:    true,
  imageUrl:       'https://cdn.kompo.it/shelf.jpg',
  dimensions:     { widthMm: 800, heightMm: 20, depthMm: 300 },
};

describe('GET /catalog', () => {
  it('200 — lista vuota', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(0);
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('page');
    expect(res.body).toHaveProperty('totalPages');
  });

  it('200 — restituisce i componenti presenti', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', sku: 'SKU-A' }));
    await repo.save(makeComponent({ id: 'c2', sku: 'SKU-B' }));

    const res = await request(app).get('/catalog');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
  });

  it('200 — filtra per categoria via query string', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', sku: 'SKU-A', category: ComponentCategory.TONDO }));
    await repo.save(makeComponent({ id: 'c2', sku: 'SKU-B', category: ComponentCategory.QUADRO }));

    const res = await request(app).get('/catalog?category=TONDO');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].category).toBe('TONDO');
  });

  it('200 — filtra per categoria KUBE via query string', async () => {
    const { app, repo } = buildApp();
    await repo.save(
      makeComponent({ id: 'c1', sku: 'SKU-I', category: ComponentCategory.KUBE }),
    );
    await repo.save(makeComponent({ id: 'c2', sku: 'SKU-T', category: ComponentCategory.TONDO }));

    const res = await request(app).get('/catalog?category=KUBE');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].category).toBe('KUBE');
  });

  it('200 — filtra per available=true', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', sku: 'SKU-A', isAvailable: true }));
    await repo.save(makeComponent({ id: 'c2', sku: 'SKU-B', isAvailable: false }));

    const res = await request(app).get('/catalog?available=true');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
  });
});

describe('GET /catalog/:id', () => {
  it('200 — restituisce il componente', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', sku: 'SKU-A' }));

    const res = await request(app).get('/catalog/c1');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('c1');
    expect(res.body.sku).toBe('SKU-A');
  });

  it('404 — componente non trovato', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/non-esiste');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error.code', 'COMPONENT_NOT_FOUND');
  });
});

describe('POST /catalog — richiede ADMIN', () => {
  it('403 — senza header X-User-Role', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/catalog').send(VALID_BODY);
    expect(res.status).toBe(403);
  });

  it('403 — con ruolo BASE', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'BASE')
      .send(VALID_BODY);
    expect(res.status).toBe(403);
  });

  it('201 — crea il componente con ruolo ADMIN e genera lo SKU da category/Type/dimensions', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send(VALID_BODY);
    expect(res.status).toBe(201);
    expect(res.body.sku).toBe('TONDO-SKU-RIPIANO-800x300');
    expect(res.body.version).toBe(1);
  });

  it('409 — DUPLICATE_COMPONENT se le stesse specifiche esistono già', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'existing', sku: 'TONDO-SKU-RIPIANO-800x300' }));

    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send(VALID_BODY);
    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error.code', 'DUPLICATE_COMPONENT');
    expect(repo.size()).toBe(1);
  });

  it('422 — SKU nel body viene rifiutato (campo non piu accettato dal client)', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, sku: 'CLIENT-PROVIDED' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — dati non validi (name vuoto)', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, name: '' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — category non valida (fuori dall\'enum) invece di essere salvata sporca', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, category: 'NOT_A_REAL_CATEGORY' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — isAvailable con tipo sbagliato', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, isAvailable: 'yes' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — dimensions con forma malformata', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, dimensions: { widthMm: 'wide' } });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — campi sconosciuti nel body (mass-assignment)', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, requestingUserId: 'spoofed-admin' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — compatibleWith rifiutato (campo rimosso dal modello)', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ ...VALID_BODY, compatibleWith: ['TONDO'] });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('400 — JSON sintatticamente non valido', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .set('Content-Type', 'application/json')
      .send('{ not valid json');
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error.code', 'INVALID_REQUEST');
  });
});

describe('PUT /catalog/:id — richiede ADMIN', () => {
  it('403 — senza ruolo ADMIN', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1' }));

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'BASE')
      .send({ expectedVersion: 1, name: 'Nuovo' });
    expect(res.status).toBe(403);
  });

  it('200 — aggiorna il componente', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', version: 1 }));

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: 1, name: 'Nome aggiornato' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Nome aggiornato');
    expect(res.body.version).toBe(2);
  });

  it('404 — componente non trovato', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .put('/catalog/non-esiste')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: 1 });
    expect(res.status).toBe(404);
  });

  it('[DS] 409 — version conflict', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', version: 5 }));

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: 1, name: 'x' });
    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error.code', 'VERSION_CONFLICT');
  });

  it('422 — expectedVersion con tipo sbagliato (prima diventava un falso VERSION_CONFLICT)', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', version: 1 }));

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: '1', name: 'x' });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it('422 — compatibleWith rifiutato (campo rimosso dal modello)', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', version: 1 }));

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: 1, compatibleWith: [] });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
  });

  it.each([
    ['dimensions', { widthMm: 1000, heightMm: 20, depthMm: 300 }],
    ['category',   ComponentCategory.KUBE],
    ['Type',       ComponentType.MENSOLA],
  ])('422 — %s immutabile (lo SKU deriva da category/Type/dimensions)', async (field, value) => {
    const { app, repo } = buildApp();
    const original = makeComponent({ id: 'c1', version: 1 });
    await repo.save(original);

    const res = await request(app)
      .put('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001')
      .send({ expectedVersion: 1, [field]: value });
    expect(res.status).toBe(422);
    expect(res.body).toHaveProperty('error.code', 'VALIDATION_ERROR');
    expect(await repo.findById('c1')).toEqual(original);
  });
});

describe('DELETE /catalog/:id — richiede ADMIN', () => {
  it('403 — senza ruolo ADMIN', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1' }));

    const res = await request(app)
      .delete('/catalog/c1')
      .set('x-user-role', 'BASE');
    expect(res.status).toBe(403);
  });

  it('204 — elimina il componente', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1' }));

    const res = await request(app)
      .delete('/catalog/c1')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001');
    expect(res.status).toBe(204);
    expect(repo.size()).toBe(0);
  });

  it('404 — componente non trovato', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .delete('/catalog/non-esiste')
      .set('x-user-role', 'ADMIN')
      .set('x-user-id', 'admin-001');
    expect(res.status).toBe(404);
  });
});

describe('GET /catalog/health', () => {
  it('200 — health check', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('status', 'ok');
  });
});

// ─── Bulk import / export ────────────────────────────────────────────────────

const IMPORT_CSV = [
  'category;Type;name;description;price;isAvailable;widthMm;heightMm;depthMm;imageUrl',
  'TONDO;RIPIANO;Ripiano 80cm;Legno;19,90;true;800;20;300;',
  'TONDO;PIEDINO;Piedino 120;;3,00;true;0;120;0;',
].join('\r\n');

function importRequest(app: express.Express, query = '') {
  return request(app)
    .post(`/catalog/import${query}`)
    .set('x-user-role', 'ADMIN')
    .set('x-user-id', 'admin-001');
}

describe('POST /catalog/import — richiede ADMIN', () => {
  it('403 — senza ruolo ADMIN', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/catalog/import')
      .set('x-user-role', 'BASE')
      .attach('file', Buffer.from(IMPORT_CSV), 'catalogo.csv');
    expect(res.status).toBe(403);
  });

  it('200 — senza dryRun esplicito fa solo l\'anteprima (operazione distruttiva)', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'old', sku: 'OLD-SKU' }));

    const res = await importRequest(app).attach('file', Buffer.from(IMPORT_CSV), 'catalogo.csv');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      dryRun: true,
      created: ['TONDO-SKU-RIPIANO-800x300', 'TONDO-SKU-PIEDINO-120'],
      updated: [], removed: ['OLD-SKU'], unchanged: 0, total: 2,
    });
    expect(repo.all().map((c) => c.sku)).toEqual(['OLD-SKU']);
  });

  it('200 — dryRun=false sostituisce il catalogo', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'old', sku: 'OLD-SKU' }));

    const res = await importRequest(app, '?dryRun=false').attach('file', Buffer.from(IMPORT_CSV), 'catalogo.csv');

    expect(res.status).toBe(200);
    expect(res.body.dryRun).toBe(false);
    expect(repo.all().map((c) => c.sku).sort()).toEqual(['TONDO-SKU-PIEDINO-120', 'TONDO-SKU-RIPIANO-800x300']);
  });

  it('200 — accetta anche .xlsx (round-trip con l\'export)', async () => {
    const { app, repo } = buildApp();
    await importRequest(app, '?dryRun=false').attach('file', Buffer.from(IMPORT_CSV), 'catalogo.csv');
    const exported = await request(app)
      .get('/catalog/export?format=xlsx')
      .set('x-user-role', 'ADMIN')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    const res = await importRequest(app).attach('file', exported.body as Buffer, 'catalogo.xlsx');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: [], updated: [], removed: [], unchanged: 2 });
    expect(repo.size()).toBe(2);
  });

  it('400 — nessun file', async () => {
    const { app } = buildApp();
    const res = await importRequest(app);
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error.code', 'INVALID_FILE');
  });

  it('400 — estensione non supportata', async () => {
    const { app } = buildApp();
    const res = await importRequest(app).attach('file', Buffer.from(IMPORT_CSV), 'catalogo.txt');
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error.code', 'INVALID_FILE');
  });

  it('400 — campo multipart con nome diverso da "file"', async () => {
    const { app } = buildApp();
    const res = await importRequest(app).attach('documento', Buffer.from(IMPORT_CSV), 'catalogo.csv');
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error.code', 'INVALID_FILE');
  });

  it('413 — file oltre 2 MB', async () => {
    const { app } = buildApp();
    const res = await importRequest(app).attach('file', Buffer.alloc(2 * 1024 * 1024 + 1, 'a'), 'catalogo.csv');
    expect(res.status).toBe(413);
    expect(res.body).toHaveProperty('error.code', 'FILE_TOO_LARGE');
  });

  it('422 — righe non valide, con dettagli per cella e catalogo intatto', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'old', sku: 'OLD-SKU' }));
    const bad = IMPORT_CSV.replace('19,90', '19,999');

    const res = await importRequest(app, '?dryRun=false').attach('file', Buffer.from(bad), 'catalogo.csv');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([{ field: 'row 2.price', reason: expect.any(String) }]);
    expect(repo.all().map((c) => c.sku)).toEqual(['OLD-SKU']);
  });
});

describe('GET /catalog/export — richiede ADMIN', () => {
  it('403 — senza ruolo ADMIN', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/export');
    expect(res.status).toBe(403);
  });

  it('200 — CSV come allegato, una riga per componente', async () => {
    const { app, repo } = buildApp();
    await repo.save(makeComponent({ id: 'c1', sku: 'A' }));
    await repo.save(makeComponent({ id: 'c2', sku: 'B' }));

    const res = await request(app).get('/catalog/export?format=csv').set('x-user-role', 'ADMIN');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="catalogo-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.text.trim().split('\r\n')).toHaveLength(3);
  });

  it('200 — xlsx di default', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/export').set('x-user-role', 'ADMIN');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
  });

  it('422 — formato non supportato', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/export?format=pdf').set('x-user-role', 'ADMIN');
    expect(res.status).toBe(422);
  });

  it('non viene catturato da GET /catalog/:id', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/catalog/export').set('x-user-role', 'BASE');
    expect(res.status).toBe(403); // a /:id lookup would have answered 404
  });
});
