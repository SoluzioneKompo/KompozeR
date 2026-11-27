/**
 * [INT] orderService + cartService — checkout genera ordine persistito
 */

import { ADMIN_CREDENTIALS } from '../helpers/adminCredentials';

const BASE = 'http://localhost:3000';
const RUN = Date.now();
// Lo SKU è generato dal backend da category/Type/dimensions (un componente per
// specifica): una larghezza unica per run evita il 409 sulle run successive.
const WIDTH_MM = 10_000 + (RUN % 10_000_000);
const SKU = `TONDO-SKU-RIPIANO-${WIDTH_MM}x302`;

let adminToken = '';
let userToken = '';
let otherUserToken = '';
let createdOrderId = '';
let createdOrderToCancelId = '';

const expeditionInfo = {
  name: 'Mario',
  surname: 'Rossi',
  mail: 'mario.rossi@example.com',
  nation: 'Italia',
  city: 'Milano',
  cap: '20100',
  address: 'Via Roma 10',
  phone: '+390212345678',
  deliveryNotes: 'Citofono Rossi',
};

async function parseJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  return res.json() as Promise<T>;
}

/**
 * Paga l'ordine (stub gateway: crea pagamento + conferma COMPLETED) e attende
 * che order-service lo porti a SUBMITTED — la transizione arriva in modo
 * asincrono tramite l'evento di pagamento su Redis Streams.
 */
async function payOrder(token: string, orderId: string, amount: number): Promise<void> {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const created = await fetch(`${BASE}/payments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderId, method: 'PAYPAL', amount, currency: 'EUR' }),
  });
  expect(created.status).toBe(201);
  const paymentId = (await parseJson(created))['id'] as string;

  const confirmed = await fetch(`${BASE}/payments/${paymentId}/confirm`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ status: 'COMPLETED' }),
  });
  expect(confirmed.status).toBe(200);

  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await fetch(`${BASE}/orders/${orderId}`, { headers });
    if ((await parseJson(res))['status'] === 'SUBMITTED') return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`[order INT] ordine ${orderId} non passato a SUBMITTED dopo il pagamento`);
}

beforeAll(async () => {
  const adminRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ADMIN_CREDENTIALS),
  });
  if (!adminRes.ok) {
    throw new Error(`[order INT] admin login fallito (${adminRes.status})`);
  }
  adminToken = ((await parseJson(adminRes)) as Record<string, string>)['token'];

  const username = `order_user_${RUN}`;
  await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      name: 'Order',
      surname: 'User',
      email: `${username}@test.com`,
      password: 'password123',
    }),
  });

  const userRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'password123' }),
  });
  if (!userRes.ok) {
    throw new Error(`[order INT] user login fallito (${userRes.status})`);
  }
  userToken = ((await parseJson(userRes)) as Record<string, string>)['token'];

  const otherUsername = `order_other_user_${RUN}`;
  await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: otherUsername,
      name: 'Order',
      surname: 'Other',
      email: `${otherUsername}@test.com`,
      password: 'password123',
    }),
  });

  const otherUserRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: otherUsername, password: 'password123' }),
  });
  if (!otherUserRes.ok) {
    throw new Error(`[order INT] other user login fallito (${otherUserRes.status})`);
  }
  otherUserToken = ((await parseJson(otherUserRes)) as Record<string, string>)['token'];

  const createComponent = await fetch(`${BASE}/catalog`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      name: `Ripiano Ordine ${RUN}`,
      description: 'Creato dal test e2e ordine',
      category: 'TONDO',
      Type: 'RIPIANO',
      price: 2990,
      isAvailable: true,
      imageUrl: '',
      dimensions: { widthMm: WIDTH_MM, heightMm: 20, depthMm: 302 },
    }),
  });
  if (!createComponent.ok) {
    throw new Error(`[order INT] creazione componente fallita (${createComponent.status})`);
  }
}, 30000);

describe('[INT] Order — checkout from cart', () => {
  it('POST /cart/checkout genera ordine AWAITING_PAYMENT, il pagamento lo porta a SUBMITTED', async () => {
    const addToCart = await fetch(`${BASE}/cart/items/${SKU}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ name: `Ripiano Ordine ${RUN}`, unitPrice: 2990, quantity: 2 }),
    });

    expect(addToCart.status).toBe(200);

    const checkout = await fetch(`${BASE}/cart/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ expeditionInfo }),
    });

    expect(checkout.status).toBe(200);
    const checkoutBody = await parseJson<Record<string, unknown>>(checkout);
    expect(checkoutBody['status']).toBe('AWAITING_PAYMENT');
    expect(checkoutBody['orderId']).toEqual(expect.any(String));

    const orderId = checkoutBody['orderId'] as string;

    const getOrder = await fetch(`${BASE}/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });

    expect(getOrder.status).toBe(200);
    const orderBody = await parseJson<Record<string, unknown>>(getOrder);
    expect(orderBody['id']).toBe(orderId);
    expect(orderBody['status']).toBe('AWAITING_PAYMENT');
    expect(orderBody['total']).toBe(5980);

    await payOrder(userToken, orderId, 5980);
    createdOrderId = orderId;

    const listOrders = await fetch(`${BASE}/orders`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(listOrders.status).toBe(200);
    const listBody = await parseJson<Record<string, unknown>>(listOrders);
    const items = listBody['items'] as Array<Record<string, unknown>>;
    expect(items.some((order) => order['id'] === orderId)).toBe(true);
  });

  it('PATCH /orders/:id/status come admin porta ordine a DONE', async () => {
    expect(createdOrderId).toBeTruthy();

    const markDone = await fetch(`${BASE}/orders/${createdOrderId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'DONE' }),
    });

    expect(markDone.status).toBe(200);
    const doneBody = await parseJson<Record<string, unknown>>(markDone);
    expect(doneBody['status']).toBe('DONE');
    expect(doneBody['doneAt']).toEqual(expect.any(String));
  });

  it('PATCH /orders/:id/cancel come admin porta ordine a CANCELLED anche se di un altro utente', async () => {
    const addToCart = await fetch(`${BASE}/cart/items/${SKU}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ name: `Ripiano Ordine ${RUN}`, unitPrice: 2990, quantity: 1 }),
    });

    expect(addToCart.status).toBe(200);

    const checkout = await fetch(`${BASE}/cart/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ expeditionInfo }),
    });

    expect(checkout.status).toBe(200);
    const checkoutBody = await parseJson<Record<string, unknown>>(checkout);
    createdOrderToCancelId = checkoutBody['orderId'] as string;
    expect(createdOrderToCancelId).toEqual(expect.any(String));

    const cancelOrder = await fetch(`${BASE}/orders/${createdOrderToCancelId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });

    expect(cancelOrder.status).toBe(200);
    const cancelledBody = await parseJson<Record<string, unknown>>(cancelOrder);
    expect(cancelledBody['status']).toBe('CANCELLED');
    expect(cancelledBody['cancelledAt']).toEqual(expect.any(String));
  });

  it('GET /orders/:id come utente mostra stato DONE', async () => {
    const getOrder = await fetch(`${BASE}/orders/${createdOrderId}`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });

    expect(getOrder.status).toBe(200);
    const orderBody = await parseJson<Record<string, unknown>>(getOrder);
    expect(orderBody['id']).toBe(createdOrderId);
    expect(orderBody['status']).toBe('DONE');
  });

  it('GET /orders/:id come utente mostra stato CANCELLED dopo azione admin', async () => {
    expect(createdOrderToCancelId).toBeTruthy();

    const getOrder = await fetch(`${BASE}/orders/${createdOrderToCancelId}`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });

    expect(getOrder.status).toBe(200);
    const orderBody = await parseJson<Record<string, unknown>>(getOrder);
    expect(orderBody['id']).toBe(createdOrderToCancelId);
    expect(orderBody['status']).toBe('CANCELLED');
  });

  it('GET /orders/:id di altro utente -> 403/404 (ownership isolation)', async () => {
    expect(createdOrderId).toBeTruthy();

    const getOrder = await fetch(`${BASE}/orders/${createdOrderId}`, {
      headers: { Authorization: `Bearer ${otherUserToken}` },
    });

    expect([403, 404]).toContain(getOrder.status);
  });
});
