/**
 * The catalog bulk import uploads a multipart file through the gateway.
 * The gateway parses JSON bodies globally (express.json) and re-serializes
 * them in the proxy (fixRequestBody): this guards that a multipart body is
 * left untouched and streamed to the downstream service byte for byte, and
 * that binary downloads (catalog export) come back intact.
 */
import express from 'express';
import request from 'supertest';
import { AddressInfo } from 'net';
import { Server } from 'http';
import { buildRoutes, ServiceUrls } from '../../src/routes';

let upstream: Server;
let received: { contentType?: string; body: Buffer } | null = null;
const BINARY = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x0d, 0x0a, 0x7b]); // zip-like bytes

beforeAll(async () => {
  const app = express();
  app.post('/catalog/import', (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received = { contentType: req.headers['content-type'], body: Buffer.concat(chunks) };
      res.json({ ok: true });
    });
  });
  app.get('/catalog/export', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="catalogo.xlsx"');
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(BINARY);
  });
  await new Promise<void>((resolve) => { upstream = app.listen(0, resolve); });
});

afterAll(async () => {
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

function buildGateway() {
  const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  const services = Object.fromEntries(
    ['auth', 'catalog', 'cad', 'cart', 'order', 'payment', 'notification', 'reporting'].map((k) => [k, url]),
  ) as unknown as ServiceUrls;

  const gateway = express();
  gateway.use(express.json());
  gateway.use(buildRoutes(services));
  return gateway;
}

describe('proxy /catalog — upload multipart e download binario', () => {
  it('inoltra il multipart intatto (boundary e contenuto del file)', async () => {
    received = null;
    const res = await request(buildGateway())
      .post('/catalog/import?dryRun=true')
      .attach('file', BINARY, 'catalogo.xlsx');

    expect(res.status).toBe(200);
    expect(received!.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(received!.body.includes(BINARY)).toBe(true);
  });

  it('restituisce il file esportato byte per byte con Content-Disposition', async () => {
    const res = await request(buildGateway())
      .get('/catalog/export')
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="catalogo.xlsx"');
    expect(Buffer.compare(res.body as Buffer, BINARY)).toBe(0);
  });
});
