// Run with a throwaway database:  TEST_DATABASE_URL=postgresql://... npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to an EMPTY test database');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.BOT_TOKEN = '1:test';
process.env.ADMIN_IDS = '900';
const { migrate, pool, q, one } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const sign = (id, { token = '1:test', age = 0 } = {}) => {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000) - age), user: JSON.stringify({ id, first_name: 'U' + id }) });
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
};
let server, base;
const call = async (id, method, path, body, init) => {
  const bin = Buffer.isBuffer(body);
  const r = await fetch(base + path, {
    method,
    headers: { 'X-Init-Data': init ?? sign(id), 'Content-Type': bin ? 'image/png' : 'application/json' },
    body: body && (bin ? body : JSON.stringify(body)),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const PNG = Buffer.from('89504e470d0a1a0a00', 'hex');
const car = (x = {}) => ({ title: 'T', car_name: 'C', price: 3500, total_tickets: 10, ends_at: new Date(Date.now() + 864e5), ...x });
const newCar = async (x) => (await call(900, 'POST', '/api/admin/raffles', car(x))).body.id;
const order = (u, raffle_id, numbers) => call(u, 'POST', '/api/orders', { raffle_id, numbers, full_name: 'Abebe Kebede', phone: '0911223344' });
const buy = async (u, r, n) => {
  const o = await order(u, r, n);
  assert.equal(o.status, 200);
  assert.equal((await call(u, 'POST', `/api/orders/${o.body.id}/receipt`, PNG)).status, 200);
  return o.body.id;
};

before(async () => {
  await migrate(); await migrate();
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => setTimeout(r, 300)); server.close(); await pool.end(); });

test('rejects forged, expired and missing logins', async () => {
  for (const init of ['', 'hash=zz', sign(5, { token: '1:other' }), sign(5, { age: 90000 })]) {
    assert.equal((await call(5, 'GET', '/api/home', null, init)).status, 401);
  }
  assert.equal((await call(5, 'GET', '/api/home')).status, 200);
});

test('normal users cannot reach admin', async () => {
  for (const [m, p] of [['GET', 'orders'], ['POST', 'raffles'], ['PUT', 'settings'], ['POST', 'broadcast'], ['GET', 'orders/1/receipt']]) {
    assert.equal((await call(5, m, '/api/admin/' + p, m === 'GET' ? null : {})).status, 403);
  }
});

test('50 people racing for one number: exactly one gets it', async () => {
  const r = await newCar();
  const res = await Promise.all(Array.from({ length: 50 }, (_, i) => order(1000 + i, r, [7])));
  assert.equal(res.filter((x) => x.status === 200).length, 1);
  assert.ok(res.filter((x) => x.status !== 200).every((x) => x.body.error === 'numbers_taken'));
});

test('bad numbers, names, phones and images are refused', async () => {
  const r = await newCar();
  for (const n of [[], [0], [11], [1.5], [1, 1], ['x']]) assert.equal((await order(5, r, n)).status, 400);
  assert.equal((await call(5, 'POST', '/api/orders', { raffle_id: r, numbers: [1], full_name: '', phone: '0911223344' })).body.error, 'bad_name');
  assert.equal((await call(5, 'POST', '/api/orders', { raffle_id: r, numbers: [1], full_name: 'A', phone: '12' })).body.error, 'bad_phone');
  const o = await order(5, r, [1]);
  assert.equal((await call(5, 'POST', `/api/orders/${o.body.id}/receipt`, Buffer.from('<svg>'))).body.error, 'bad_image');
  assert.equal((await call(6, 'POST', `/api/orders/${o.body.id}/receipt`, PNG)).status, 404);
});

test('reject frees the number; approve keeps it; deciding twice fails', async () => {
  const r = await newCar();
  const a = await buy(5, r, [1, 2]);
  assert.equal((await order(6, r, [2])).status, 409);
  assert.equal((await call(900, 'POST', `/api/admin/orders/${a}/reject`, { reason: 'no money' })).status, 200);
  const b = await buy(6, r, [2]);
  assert.equal((await call(900, 'POST', `/api/admin/orders/${b}/approve`, {})).status, 200);
  assert.equal((await call(900, 'POST', `/api/admin/orders/${b}/reject`, {})).status, 409);
  assert.equal((await one('SELECT phone FROM orders WHERE id=$1', [b])).phone, '251911223344');
});

test('expired holds: numbers free up, late payer keeps them only if still free', async () => {
  const r = await newCar();
  const a = (await order(5, r, [3])).body.id;
  await q(`UPDATE orders SET reserved_until=now()-interval '1 min' WHERE id=$1`, [a]);
  assert.deepEqual((await call(6, 'GET', `/api/raffles/${r}/taken`)).body, []);
  assert.equal((await call(5, 'POST', `/api/orders/${a}/receipt`, PNG)).status, 200);
  const b = (await order(5, r, [4])).body.id;
  await q(`UPDATE orders SET reserved_until=now()-interval '1 min' WHERE id=$1`, [b]);
  await buy(6, r, [4]);
  assert.equal((await call(5, 'POST', `/api/orders/${b}/receipt`, PNG)).body.error, 'late_taken');
});

test('draw: only when finished and checked, only approved tickets, only once', async () => {
  const r = await newCar();
  const a = await buy(5, r, [5]);
  const draw = () => call(900, 'POST', `/api/admin/raffles/${r}/draw`, {});
  assert.equal((await draw()).body.error, 'orders_open');
  await call(900, 'POST', `/api/admin/orders/${a}/approve`, {});
  assert.equal((await draw()).body.error, 'not_ended');
  await q(`UPDATE raffles SET ends_at=now()-interval '1 min' WHERE id=$1`, [r]);
  assert.equal((await order(6, r, [6])).body.error, 'ended');
  const res = await Promise.all([draw(), draw()]);
  assert.deepEqual(res.map((x) => x.status).sort(), [200, 409]);
  assert.equal(res.find((x) => x.status === 200).body.number, 5);
  const pub = (await call(6, 'GET', '/api/home')).body.raffles.find((x) => x.id === r);
  assert.equal(pub.winner_name, 'Abebe K.');
  assert.ok(!JSON.stringify(pub).includes('Kebede'));
});

test('admin edits: date moves, total cannot drop below a sold number, sold cars are not deleted', async () => {
  const r = await newCar();
  await buy(5, r, [9]);
  const put = (x) => call(900, 'PUT', `/api/admin/raffles/${r}`, car(x));
  const d = new Date(Date.now() + 9 * 864e5);
  assert.equal((await put({ ends_at: d })).status, 200);
  assert.equal(+new Date((await one('SELECT ends_at FROM raffles WHERE id=$1', [r])).ends_at), +d);
  assert.equal((await put({ total_tickets: 8 })).body.error, 'total_below_sold');
  assert.equal((await call(900, 'DELETE', `/api/admin/raffles/${r}`)).body.error, 'has_orders');
  assert.equal((await call(900, 'DELETE', `/api/admin/raffles/${await newCar()}`)).status, 200);
});

test('in-person numbers: blocked in the app, in the draw, can be freed, never touch app buyers', async () => {
  const r = await newCar();
  const mark = (b, u = 900) => call(u, 'POST', `/api/admin/raffles/${r}/numbers`, b);
  const view = async () => (await call(900, 'GET', `/api/admin/raffles/${r}/numbers`)).body;
  assert.equal((await mark({ add: [1] }, 5)).status, 403);
  await buy(5, r, [9]);
  assert.equal((await mark({ add: [1, 2, 3], full_name: 'Walk In', phone: '0911000000' })).status, 200);
  assert.equal((await order(6, r, [2])).body.error, 'numbers_taken');
  assert.equal((await mark({ add: [4, 9] })).body.error, 'numbers_taken');
  assert.deepEqual((await call(5, 'GET', `/api/raffles/${r}/taken`)).body, [1, 2, 3, 9]); // nothing half saved
  for (const add of [[0], [11], [1.5], ['4'], 'x']) assert.equal((await mark({ add })).body.error, 'bad_numbers');
  assert.equal((await mark({ remove: [2, 9] })).status, 200); // 9 belongs to an app buyer and must stay
  const v = await view();
  assert.deepEqual(v.app, [9]);
  assert.deepEqual(v.in_person[0].numbers, [1, 3]);
  assert.equal((await one('SELECT amount FROM orders WHERE id=$1', [v.in_person[0].id])).amount, 7000);
  const pub = (await call(6, 'GET', '/api/home')).body.raffles.find((x) => x.id === r);
  assert.equal(pub.sold, 3);
  assert.equal(pub.participants, 2);
  assert.ok((await call(900, 'GET', '/api/admin/orders?status=approved')).body.some((o) => o.in_person && o.full_name === 'Walk In'));
  // Freeing everything leaves nothing behind.
  await mark({ remove: [1, 3] });
  assert.deepEqual((await view()).in_person, []);
});

test('an in-person buyer can win, with or without a name', async () => {
  for (const full_name of ['Walk In', '']) {
    const r = await newCar();
    await call(900, 'POST', `/api/admin/raffles/${r}/numbers`, { add: [4], full_name });
    await q(`UPDATE raffles SET ends_at=now()-interval '1 min' WHERE id=$1`, [r]);
    const d = await call(900, 'POST', `/api/admin/raffles/${r}/draw`, {});
    assert.equal(d.status, 200);
    assert.equal(d.body.number, 4);
    assert.equal((await call(900, 'POST', `/api/admin/raffles/${r}/numbers`, { remove: [4] })).body.error, 'already_drawn');
    assert.equal((await call(5, 'GET', '/api/home')).status, 200);
  }
});
