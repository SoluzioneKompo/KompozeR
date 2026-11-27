/**
 * [INT] catalogService — test e2e attraverso il gateway (localhost:3000)
 *
 * Dati persistiti su MongoDB dopo l'esecuzione — visibili in Compass:
 *   Connessione catalog DB: mongodb://root:changeme@localhost:27018/?authSource=admin
 *   Collection:             catalogdb.components
 *
 * Prerequisito: globalSetup ha eseguito il seed (utente ADMIN di DEVUSER.json).
 *
 * Lo SKU e generato dal backend da category/Type/dimensions (non e piu
 * accettato dal client) — vedi domain/services/generateSku. Un componente per
 * specifica: stesse specifiche → 409 DUPLICATE_COMPONENT.
 * I dati NON vengono puliti: restano visibili in Compass (utile per debuggare),
 * quindi ogni run usa una larghezza unica (WIDTH_MM) per non collidere.
 */

import { ADMIN_CREDENTIALS } from '../helpers/adminCredentials';

const BASE = 'http://localhost:3000';
const RUN = Date.now();
const SEARCH_TOKEN = `catalog-e2e-${RUN}`;
const WIDTH_MM = 10_000 + (RUN % 10_000_000);

let adminToken = '';
let baseToken  = '';
let componentId = '';
let createdSku = '';
let kubeSku = '';

// ── Setup: login come ADMIN e come utente BASE ────────────────────────────────

beforeAll(async () => {
  // Login admin (utente di DEVUSER.json — creato/aggiornato dal globalSetup tramite seed)
  const adminLoginRes = await fetch(`${BASE}/auth/login`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(ADMIN_CREDENTIALS),
  });
  if (!adminLoginRes.ok) {
    throw new Error(
      `[catalog INT] Login admin fallito (${adminLoginRes.status}) — il seed è stato eseguito?`,
    );
  }
  adminToken = ((await adminLoginRes.json()) as Record<string, unknown>)['token'] as string;

  // Registra + login utente BASE (per i test di accesso negato)
  const suffix = `b${Date.now()}`;
  await fetch(`${BASE}/auth/register`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({
      username: `base_${suffix}`,
      name: 'Base',
      surname: 'User',
      email:    `base_${suffix}@test.com`,
      password: 'password123',
    }),
  });
  const baseLoginRes = await fetch(`${BASE}/auth/login`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ username: `base_${suffix}`, password: 'password123' }),
  });
  baseToken = ((await baseLoginRes.json()) as Record<string, unknown>)['token'] as string;
});

// ── Accesso protetto ─────────────────────────────────────────────────────────

describe('[INT] Catalog — accesso protetto', () => {
  it('GET /catalog → 401 senza token (gateway blocca prima del servizio)', async () => {
    const res = await fetch(`${BASE}/catalog`);
    expect(res.status).toBe(401);
  });

  it('GET /catalog → 200 con token BASE, risposta paginata valida', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      headers: { Authorization: `Bearer ${baseToken}` },
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body).toHaveProperty('items');
    expect(body).toHaveProperty('total');
    expect(body).toHaveProperty('page');
    expect(body).toHaveProperty('totalPages');
    expect(Array.isArray(body['items'])).toBe(true);
  });
});

// ── CRUD admin ───────────────────────────────────────────────────────────────

describe('[INT] Catalog — CRUD (ruolo ADMIN)', () => {
  it('POST /catalog → 403 con ruolo BASE (catalog-service rifiuta)', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baseToken}` },
      body: JSON.stringify({
        name:           'Non dovrebbe crearsi',
        description:    '',
        category:       'TONDO',
        Type:           'RIPIANO',
        price:          100,
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: 1, heightMm: 1, depthMm: 1 },
      }),
    });
    expect(res.status).toBe(403);
    // → nessun documento in Compass
  });

  it('POST /catalog → 201, crea componente TONDO/RIPIANO con SKU generato da category/Type/dimensions (visibile in Compass → catalogdb.components)', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name:           'Ripiano test integrazione',
        description:    `Creato dai test e2e ${SEARCH_TOKEN} — sicuro da eliminare`,
        category:       'TONDO',
        Type:           'RIPIANO',
        price:          2500,           // 25,00 €
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: WIDTH_MM, heightMm: 20, depthMm: 300 },
      }),
    });
    expect(res.status).toBe(201);

    const body = await res.json() as Record<string, unknown>;
    expect(body['sku']).toBe(`TONDO-SKU-RIPIANO-${WIDTH_MM}x300`);
    expect(body['price']).toBe(2500);
    expect(body['version']).toBe(1);      // OCC: parte da 1
    componentId = body['id'] as string;
    createdSku  = body['sku'] as string;
    // → Compass: catalogdb.components — documento con version=1, price=2500
  });

  it('POST /catalog → 409 DUPLICATE_COMPONENT con le stesse specifiche (un componente per specifica)', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name:           'Doppione',
        description:    '',
        category:       'TONDO',
        Type:           'RIPIANO',
        price:          1000,
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: WIDTH_MM, heightMm: 20, depthMm: 300 }, // stesse specifiche del test precedente
      }),
    });
    expect(res.status).toBe(409);

    const body = await res.json() as { error: { code: string; message: string } };
    expect(body.error.code).toBe('DUPLICATE_COMPONENT');
    expect(body.error.message).toContain(createdSku);
  });

  it('POST /catalog → 422 VALIDATION_ERROR con name vuoto', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name:           '',              // campo obbligatorio vuoto
        description:    '',
        category:       'TONDO',
        Type:           'RIPIANO',
        price:          1000,
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: 1, heightMm: 1, depthMm: 1 },
      }),
    });
    expect(res.status).toBe(422);

    const body = await res.json() as Record<string, unknown>;
    const error = body['error'] as Record<string, unknown>;
    expect(error['code']).toBe('VALIDATION_ERROR');
  });

  it('POST /catalog → 422 VALIDATION_ERROR se il body include ancora uno sku (campo non piu accettato)', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        sku:            'CLIENT-PROVIDED',
        name:           'Non dovrebbe crearsi',
        description:    '',
        category:       'TONDO',
        Type:           'RIPIANO',
        price:          1000,
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: 1, heightMm: 1, depthMm: 1 },
      }),
    });
    expect(res.status).toBe(422);

    const body = await res.json() as Record<string, unknown>;
    const error = body['error'] as Record<string, unknown>;
    expect(error['code']).toBe('VALIDATION_ERROR');
  });

  it('POST /catalog → 201, crea componente KUBE/RIPIANO', async () => {
    const res = await fetch(`${BASE}/catalog`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name:           'Ripiano kube test integrazione',
        description:    `Creato dai test e2e ${SEARCH_TOKEN} — categoria kube`,
        category:       'KUBE',
        Type:           'RIPIANO',
        price:          2700,
        isAvailable:    true,
        imageUrl:       '',
        dimensions:     { widthMm: WIDTH_MM, heightMm: 20, depthMm: 300 },
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as Record<string, unknown>;
    expect(body['sku']).toBe(`KUBE-SKU-RIPIANO-${WIDTH_MM}x300`);
    expect(body['category']).toBe('KUBE');
    kubeSku = body['sku'] as string;
  });
});

// ── Lettura e filtri ─────────────────────────────────────────────────────────

describe('[INT] Catalog — lettura e filtri', () => {
  it('GET /catalog/:id → 200, recupera il componente creato', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body['id']).toBe(componentId);
    expect(body['name']).toBe('Ripiano test integrazione');
    expect(body['version']).toBe(1);
  });

  it('GET /catalog → 200, il componente compare nella lista', async () => {
    const res = await fetch(`${BASE}/catalog?search=${encodeURIComponent(SEARCH_TOKEN)}&limit=100`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const body = await res.json() as Record<string, unknown>;
    const items = body['items'] as Array<Record<string, unknown>>;
    const found = items.find(i => i['id'] === componentId);
    expect(found).toBeDefined();
  });

  it('GET /catalog?category=TONDO → 200, solo componenti TONDO', async () => {
    const res = await fetch(`${BASE}/catalog?category=TONDO&search=${encodeURIComponent(SEARCH_TOKEN)}&limit=100`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items.some(i => i['id'] === componentId)).toBe(true);
    expect(items.every(i => i['category'] === 'TONDO')).toBe(true);
  });

  it('GET /catalog?category=KUBE → 200, solo componenti KUBE', async () => {
    const res = await fetch(`${BASE}/catalog?category=KUBE&search=${encodeURIComponent(SEARCH_TOKEN)}&limit=100`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items.some(i => i['sku'] === kubeSku)).toBe(true);
    expect(items.every(i => i['category'] === 'KUBE')).toBe(true);
  });

  it('GET /catalog?available=true → 200, contiene il componente (isAvailable=true)', async () => {
    const res = await fetch(`${BASE}/catalog?available=true&search=${encodeURIComponent(SEARCH_TOKEN)}&limit=100`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    const items = body['items'] as Array<Record<string, unknown>>;
    expect(items.some(i => i['id'] === componentId)).toBe(true);
  });

  it('GET /catalog/:id → 404 su ID inesistente', async () => {
    const res = await fetch(`${BASE}/catalog/id-che-non-esiste`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(404);

    const body = await res.json() as Record<string, unknown>;
    const error = body['error'] as Record<string, unknown>;
    expect(error['code']).toBe('COMPONENT_NOT_FOUND');
  });
});

// ── Aggiornamento + OCC ──────────────────────────────────────────────────────

describe('[INT] Catalog — aggiornamento e OCC [DS]', () => {
  it('PUT /catalog/:id → 200, aggiorna prezzo e nome — version 1→2 (visibile in Compass)', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        expectedVersion: 1,       // [DS] OCC: versione attesa
        price:           3000,    // nuovo prezzo: 30,00 €
        name:            'Ripiano aggiornato',
      }),
    });
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body['price']).toBe(3000);
    expect(body['name']).toBe('Ripiano aggiornato');
    expect(body['version']).toBe(2);  // [DS] versione incrementata
    // → Compass: stesso documento, ora version=2 price=3000
  });

  it('[DS] PUT /catalog/:id → 409 VERSION_CONFLICT con versione stale', async () => {
    // Inviamo expectedVersion=1 ma il documento è già alla versione 2
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ expectedVersion: 1, price: 9999 }),
    });
    expect(res.status).toBe(409);

    const body = await res.json() as Record<string, unknown>;
    const error = body['error'] as Record<string, unknown>;
    expect(error['code']).toBe('VERSION_CONFLICT');
    // → Compass: il documento rimane intatto con version=2 (no silent overwrite)
  });

  it('PUT /catalog/:id → 403 con ruolo BASE', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baseToken}` },
      body: JSON.stringify({ expectedVersion: 2, price: 1 }),
    });
    expect(res.status).toBe(403);
  });
});

// ── Eliminazione ─────────────────────────────────────────────────────────────

describe('[INT] Catalog — eliminazione', () => {
  it('DELETE /catalog/:id → 403 con ruolo BASE', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      method:  'DELETE',
      headers: { Authorization: `Bearer ${baseToken}` },
    });
    expect(res.status).toBe(403);
  });

  it('DELETE /catalog/:id → 204, elimina il componente', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      method:  'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(204);
    // → Compass: il documento scompare da catalogdb.components
  });

  it('GET /catalog/:id → 404 dopo eliminazione', async () => {
    const res = await fetch(`${BASE}/catalog/${componentId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(404);

    const body = await res.json() as Record<string, unknown>;
    const error = body['error'] as Record<string, unknown>;
    expect(error['code']).toBe('COMPONENT_NOT_FOUND');
  });
});

// ── Import / export massivo ──────────────────────────────────────────────────
// Solo operazioni non distruttive: export, anteprima (dryRun) e file non validi.
// Un import reale sostituirebbe il catalogo condiviso dagli altri test.

async function catalogTotal(): Promise<number> {
  const res = await fetch(`${BASE}/catalog?limit=1`, { headers: { Authorization: `Bearer ${adminToken}` } });
  return ((await res.json()) as Record<string, number>)['total'];
}

function uploadForm(content: string, filename: string): FormData {
  const form = new FormData();
  form.append('file', new Blob([content]), filename);
  return form;
}

const IMPORT_HEADER = 'category;Type;name;description;price;isAvailable;widthMm;heightMm;depthMm;imageUrl';

describe('[INT] Catalog — import/export massivo (ruolo ADMIN)', () => {
  it('GET /catalog/export → 403 con ruolo BASE', async () => {
    const res = await fetch(`${BASE}/catalog/export`, { headers: { Authorization: `Bearer ${baseToken}` } });
    expect(res.status).toBe(403);
  });

  it('POST /catalog/import → 403 con ruolo BASE', async () => {
    const res = await fetch(`${BASE}/catalog/import?dryRun=true`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${baseToken}` },
      body:    uploadForm(`${IMPORT_HEADER}\n`, 'catalogo.csv'),
    });
    expect(res.status).toBe(403);
  });

  it('GET /catalog/export?format=csv → allegato con una riga per componente, attraverso il gateway', async () => {
    const res = await fetch(`${BASE}/catalog/export?format=csv`, { headers: { Authorization: `Bearer ${adminToken}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="catalogo-\d{4}-\d{2}-\d{2}\.csv"$/);

    const lines = (await res.text()).replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe(IMPORT_HEADER);
    expect(lines.length - 1).toBe(await catalogTotal());
  });

  it('GET /catalog/export?format=xlsx → workbook binario integro (firma zip)', async () => {
    const res = await fetch(`${BASE}/catalog/export?format=xlsx`, { headers: { Authorization: `Bearer ${adminToken}` } });
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]); // "PK"
  });

  it('POST /catalog/import?dryRun=true → anteprima attraverso il gateway (multipart), nessuna scrittura', async () => {
    const before = await catalogTotal();
    const sku = `KUBE-SKU-MENSOLA-${WIDTH_MM}x123`; // misura che non esiste nel catalogo
    const csv = `${IMPORT_HEADER}\nKUBE;MENSOLA;Mensola e2e;;9,90;si;${WIDTH_MM};20;123;\n`;

    const res = await fetch(`${BASE}/catalog/import?dryRun=true`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body:    uploadForm(csv, 'catalogo.csv'),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body['dryRun']).toBe(true);
    expect(body['created']).toEqual([sku]);
    expect(body['total']).toBe(1);
    expect(await catalogTotal()).toBe(before);
  });

  it('POST /catalog/import → 422 con dettagli per cella su file non valido, catalogo intatto', async () => {
    const before = await catalogTotal();
    const res = await fetch(`${BASE}/catalog/import?dryRun=false`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body:    uploadForm(`${IMPORT_HEADER}\nTONDO;RIPIANO;R;;19,999;true;800;20;300;\n`, 'catalogo.csv'),
    });
    expect(res.status).toBe(422);
    const body = await res.json() as { error: { details: { field: string }[] } };
    expect(body.error.details.map((d) => d.field)).toEqual(['row 2.price']);
    expect(await catalogTotal()).toBe(before);
  });

  it('POST /catalog/import → 400 su estensione non supportata', async () => {
    const res = await fetch(`${BASE}/catalog/import`, {
      method:  'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body:    uploadForm('x', 'catalogo.pdf'),
    });
    expect(res.status).toBe(400);
  });
});
