// All raffle rules live here; the web API and the bot both call these functions.
import { randomInt } from 'node:crypto';
import { q, one, tx } from './db.js';
import { t, fmtNumbers, LANGS } from './i18n.js';

export class AppError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}
const need = (ok, code, status) => {
  if (!ok) throw new AppError(code, status);
};

export const MAX_PER_ORDER = 20;
const holdMinutes = () => Number(process.env.RESERVE_MINUTES || 60);

// The bot registers itself here so this file never depends on Telegram being reachable.
let notifier = { user: async () => {}, adminsNewOrder: async () => {} };
export const setNotifier = (n) => { notifier = n; };
const background = (p) => p.catch((e) => console.error('Notify failed:', e.message));

const text = (v, max, code) => {
  const s = String(v ?? '').trim();
  need(s.length > 0 && s.length <= max, code);
  return s;
};
const optional = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, min, max, code) => {
  const n = Number(v);
  need(Number.isInteger(n) && n >= min && n <= max, code);
  return n;
};

/** Ethiopian numbers in any common form become 2519XXXXXXXX / 2517XXXXXXXX. */
export function normalizePhone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (/^0[79]\d{8}$/.test(d)) d = '251' + d.slice(1);
  else if (/^[79]\d{8}$/.test(d)) d = '251' + d;
  need(/^\d{10,15}$/.test(d), 'bad_phone');
  return d;
}

/* ---------- users ---------- */
export const upsertUser = (u) =>
  one(
    `INSERT INTO users (id, first_name, username) VALUES ($1,$2,$3)
     ON CONFLICT (id) DO UPDATE SET first_name=$2, username=$3 RETURNING *`,
    [u.id, u.first_name || '', u.username || null],
  );

export const setLang = async (id, lang) => {
  need(LANGS.includes(lang), 'bad_lang');
  await q('UPDATE users SET lang=$2 WHERE id=$1', [id, lang]);
};
export const setPhone = (id, phone) =>
  q('UPDATE users SET phone=$2 WHERE id=$1', [id, normalizePhone(phone)]);

/* ---------- raffles ---------- */
// "Sold" = payment proof sent or approved. Unpaid holds are not counted as sold.
const RAFFLE_SELECT = `
  SELECT r.*,
    COALESCE(s.sold,0)::int AS sold, COALESCE(s.participants,0)::int AS participants,
    COALESCE(s.pending,0)::int AS pending,
    (SELECT COALESCE(array_agg(i.id ORDER BY i.id), '{}') FROM images i WHERE i.raffle_id=r.id) AS images,
    w.full_name AS winner_full_name
  FROM raffles r
  LEFT JOIN LATERAL (
    SELECT SUM(cardinality(o.numbers)) sold, COUNT(DISTINCT COALESCE('u' || o.user_id, 'o' || o.id)) participants,
      COUNT(*) FILTER (WHERE o.status='pending') pending
    FROM orders o WHERE o.raffle_id=r.id AND o.status IN ('pending','approved')
  ) s ON true
  LEFT JOIN orders w ON w.id=r.winner_order_id`;

const maskName = (n) => {
  const [first, second] = String(n || '').trim().split(/\s+/);
  return second ? `${first} ${[...second][0]}.` : first;
};

export async function listRaffles({ admin = false } = {}) {
  const rows = await q(
    `${RAFFLE_SELECT} ${admin ? '' : 'WHERE r.active'} ORDER BY r.featured DESC, r.ends_at`,
  );
  return rows.map(({ winner_full_name, winner_order_id, pending, ...r }) => ({
    ...r,
    ended: new Date(r.ends_at) <= new Date(),
    winner_name: winner_full_name ? (admin ? winner_full_name : maskName(winner_full_name)) : null,
    ...(admin ? { pending } : {}),
  }));
}

export async function takenNumbers(raffleId) {
  await releaseExpired();
  return (await q('SELECT number FROM tickets WHERE raffle_id=$1 ORDER BY number', [raffleId]))
    .map((r) => r.number);
}

export async function saveRaffle(id, b) {
  const endsAt = new Date(b.ends_at);
  need(!Number.isNaN(+endsAt), 'bad_date');
  const v = [
    text(b.title, 100, 'bad_title'),
    text(b.car_name, 100, 'bad_car_name'),
    optional(b.color, 60),
    optional(b.description, 2000),
    int(b.price, 1, 100_000_000, 'bad_price'),
    int(b.total_tickets, 1, 100_000, 'bad_total'),
    endsAt,
    !!b.featured,
    b.active !== false,
    int(b.stars ?? 5, 0, 5, 'bad_stars'),
  ];
  return tx(async (c) => {
    if (id) {
      const cur = (await c.query('SELECT * FROM raffles WHERE id=$1 FOR UPDATE', [id])).rows[0];
      need(cur, 'not_found', 404);
      if (cur.winner_number != null) {
        need(+cur.ends_at === +endsAt && cur.total_tickets === v[5] && cur.price === v[4], 'already_drawn', 409);
      }
      const { max } = (await c.query('SELECT MAX(number) max FROM tickets WHERE raffle_id=$1', [id])).rows[0];
      need(!max || v[5] >= max, 'total_below_sold', 409);
    }
    if (v[7]) await c.query('UPDATE raffles SET featured=false WHERE featured');
    const cols = ['title', 'car_name', 'color', 'description', 'price', 'total_tickets', 'ends_at', 'featured', 'active', 'stars'];
    const sql = id
      ? `UPDATE raffles SET ${cols.map((k, i) => `${k}=$${i + 1}`).join(',')} WHERE id=$11 RETURNING id`
      : `INSERT INTO raffles (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`;
    return (await c.query(sql, id ? [...v, id] : v)).rows[0];
  });
}

export async function deleteRaffle(id) {
  const { n } = await one('SELECT COUNT(*)::int n FROM orders WHERE raffle_id=$1', [id]);
  need(n === 0, 'has_orders', 409); // keep sales records; admin can hide the car instead
  await q('DELETE FROM raffles WHERE id=$1', [id]);
}

/* ---------- buying ---------- */
/** Frees numbers held by people who never sent a payment proof. */
export async function releaseExpired(c = { query: (s, p) => q(s, p) }) {
  await c.query(`WITH e AS (
      UPDATE orders SET status='expired'
      WHERE status='reserved' AND reserved_until < now() RETURNING id)
    DELETE FROM tickets WHERE order_id IN (SELECT id FROM e)`);
}

async function claim(c, raffleId, orderId, numbers) {
  const r = await c.query(
    `INSERT INTO tickets (raffle_id, number, order_id)
     SELECT $1, n, $2 FROM unnest($3::int[]) n ON CONFLICT DO NOTHING RETURNING number`,
    [raffleId, orderId, numbers],
  );
  return r.rows.length === numbers.length;
}

export async function createOrder(userId, b) {
  const fullName = text(b.full_name, 100, 'bad_name');
  const phone = normalizePhone(b.phone);
  need(Array.isArray(b.numbers), 'bad_numbers');
  const numbers = [...new Set(b.numbers.map(Number))].sort((x, y) => x - y);
  need(numbers.length >= 1 && numbers.length <= MAX_PER_ORDER && numbers.length === b.numbers.length, 'bad_numbers');
  return tx(async (c) => {
    await releaseExpired(c);
    const r = (await c.query('SELECT * FROM raffles WHERE id=$1 FOR UPDATE', [int(b.raffle_id, 1, 2 ** 31 - 1, 'not_found')])).rows[0];
    need(r && r.active, 'not_found', 404);
    need(r.winner_number == null && r.ends_at > new Date(), 'ended', 409);
    need(numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= r.total_tickets), 'bad_numbers');
    // One unpaid hold per person per car, so nobody can block numbers by opening many orders.
    await c.query(`WITH e AS (
        UPDATE orders SET status='expired'
        WHERE user_id=$1 AND raffle_id=$2 AND status='reserved' RETURNING id)
      DELETE FROM tickets WHERE order_id IN (SELECT id FROM e)`, [userId, r.id]);
    const o = (await c.query(
      `INSERT INTO orders (user_id, raffle_id, full_name, phone, numbers, amount, reserved_until)
       VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7))
       RETURNING id, numbers, amount, reserved_until`,
      [userId, r.id, fullName, phone, numbers, numbers.length * r.price, holdMinutes()],
    )).rows[0];
    need(await claim(c, r.id, o.id, numbers), 'numbers_taken', 409);
    await c.query('UPDATE users SET full_name=$2, phone=$3 WHERE id=$1', [userId, fullName, phone]);
    return o;
  });
}

export function imageMime(buf) {
  if (Buffer.isBuffer(buf)) {
    if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
    if (buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  }
  throw new AppError('bad_image');
}

export async function submitReceipt(userId, orderId, buf, senderAccount) {
  const mime = imageMime(buf);
  const out = await tx(async (c) => {
    const ref = (await c.query('SELECT raffle_id FROM orders WHERE id=$1 AND user_id=$2', [orderId, userId])).rows[0];
    need(ref, 'not_found', 404);
    const r = (await c.query('SELECT title, winner_number FROM raffles WHERE id=$1 FOR UPDATE', [ref.raffle_id])).rows[0];
    const o = (await c.query('SELECT id, numbers, status FROM orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0];
    need(['reserved', 'expired'].includes(o.status), 'already_sent', 409);
    need(r.winner_number == null, 'ended', 409);
    // The hold ran out while they were paying: take the same numbers back if still free.
    if (o.status === 'expired') need(await claim(c, ref.raffle_id, o.id, o.numbers), 'late_taken', 409);
    await c.query(
      `UPDATE orders SET status='pending', receipt=$2, receipt_mime=$3, sender_account=$4 WHERE id=$1`,
      [orderId, buf, mime, optional(senderAccount, 60)],
    );
    return { title: r.title, numbers: o.numbers };
  });
  background(tell(userId, 'received', out.title, out.numbers));
  background(notifier.adminsNewOrder(orderId));
}

/** Saves an in-app notification and sends the same text in the Telegram chat. */
async function tell(userId, key, title, numbers, reason = '') {
  const u = await one('SELECT lang FROM users WHERE id=$1', [userId]);
  const body = t(key, u.lang, { title, numbers: fmtNumbers(numbers), reason });
  await q('INSERT INTO notifications (user_id, body) VALUES ($1,$2)', [userId, body]);
  await notifier.user(userId, body);
}

export const myOrders = (userId) =>
  q(`SELECT o.id, o.numbers, o.amount, o.status, o.phone, o.reject_reason, o.created_at,
       r.title, r.car_name, r.ends_at, r.winner_number,
       (SELECT MIN(i.id) FROM images i WHERE i.raffle_id=r.id) AS image
     FROM orders o JOIN raffles r ON r.id=o.raffle_id
     WHERE o.user_id=$1 AND o.status IN ('pending','approved','rejected') ORDER BY o.id DESC`, [userId]);

/* ---------- admin ---------- */
export const orderDetails = (id) =>
  one(`SELECT o.id, o.user_id, o.full_name, o.phone, o.numbers, o.amount, o.status, o.sender_account,
         o.receipt, o.receipt_mime, r.title FROM orders o JOIN raffles r ON r.id=o.raffle_id WHERE o.id=$1`, [id]);

export const listOrders = (status) =>
  q(`SELECT o.id, o.full_name, o.phone, o.numbers, o.amount, o.status, o.sender_account, o.reject_reason,
       o.created_at, r.title, u.username, o.user_id IS NULL AS in_person
     FROM orders o JOIN raffles r ON r.id=o.raffle_id LEFT JOIN users u ON u.id=o.user_id
     WHERE o.status=$1 ORDER BY o.id ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`, [status]);

export async function decideOrder(adminId, orderId, approve, reason = '') {
  reason = optional(reason, 300);
  const o = await tx(async (c) => {
    const row = (await c.query(
      `UPDATE orders SET status=$2, decided_by=$3, decided_at=now(), reject_reason=$4
       WHERE id=$1 AND status='pending' RETURNING user_id, raffle_id, numbers`,
      [orderId, approve ? 'approved' : 'rejected', adminId, reason],
    )).rows[0];
    need(row, 'already_decided', 409);
    if (!approve) await c.query('DELETE FROM tickets WHERE order_id=$1', [orderId]);
    const r = (await c.query('SELECT title FROM raffles WHERE id=$1', [row.raffle_id])).rows[0];
    return { ...row, title: r.title };
  });
  background(tell(o.user_id, approve ? 'approved' : 'rejected', o.title, o.numbers, reason));
}

/** For the admin number grid: numbers taken in the app, and in-person sales with their buyers. */
export async function raffleNumbers(raffleId) {
  const taken = await takenNumbers(raffleId);
  const inPerson = await q(
    `SELECT id, full_name, phone, numbers FROM orders
     WHERE raffle_id=$1 AND user_id IS NULL AND status='approved' ORDER BY id DESC`, [raffleId]);
  const mine = new Set(inPerson.flatMap((o) => o.numbers));
  return { app: taken.filter((n) => !mine.has(n)), in_person: inPerson };
}

/**
 * Admin records numbers sold in person (add) or frees ones recorded by mistake (remove).
 * They are stored as approved orders, so these buyers are in the draw like everyone else.
 * Numbers bought in the app can never be changed here.
 */
export async function markNumbers(adminId, raffleId, b) {
  const clean = (v) => {
    need(Array.isArray(v ?? []), 'bad_numbers');
    const a = [...new Set(v ?? [])].sort((x, y) => x - y);
    need(a.every((n) => Number.isInteger(n) && n >= 1), 'bad_numbers');
    return a;
  };
  const add = clean(b.add);
  const remove = clean(b.remove);
  const name = optional(b.full_name, 100);
  const phone = String(b.phone ?? '').trim() ? normalizePhone(b.phone) : '';
  await tx(async (c) => {
    await releaseExpired(c);
    const r = (await c.query('SELECT * FROM raffles WHERE id=$1 FOR UPDATE', [raffleId])).rows[0];
    need(r, 'not_found', 404);
    need(r.winner_number == null, 'already_drawn', 409);
    need(add.every((n) => n <= r.total_tickets), 'bad_numbers');
    if (remove.length) {
      const del = (await c.query(
        `DELETE FROM tickets t USING orders o
         WHERE o.id=t.order_id AND o.user_id IS NULL AND t.raffle_id=$1 AND t.number=ANY($2::int[])
         RETURNING t.number, t.order_id`, [raffleId, remove])).rows;
      for (const orderId of new Set(del.map((d) => d.order_id))) {
        const o = (await c.query('SELECT numbers, amount FROM orders WHERE id=$1', [orderId])).rows[0];
        const gone = new Set(remove);
        const rest = o.numbers.filter((n) => !gone.has(n));
        if (rest.length) {
          await c.query('UPDATE orders SET numbers=$2, amount=$3 WHERE id=$1',
            [orderId, rest, (o.amount / o.numbers.length) * rest.length]);
        } else await c.query('DELETE FROM orders WHERE id=$1', [orderId]);
      }
    }
    if (add.length) {
      const amount = add.length * r.price;
      need(amount <= 2 ** 31 - 1, 'bad_numbers');
      const o = (await c.query(
        `INSERT INTO orders (user_id, raffle_id, full_name, phone, numbers, amount, status, reserved_until, decided_by, decided_at)
         VALUES (NULL,$1,$2,$3,$4,$5,'approved',now(),$6,now()) RETURNING id`,
        [raffleId, name, phone, add, amount, adminId])).rows[0];
      need(await claim(c, raffleId, o.id, add), 'numbers_taken', 409);
    }
  });
}

/** Picks one approved ticket at random. Runs once per car and cannot be repeated. */
export async function drawWinner(raffleId) {
  const res = await tx(async (c) => {
    await releaseExpired(c);
    const r = (await c.query('SELECT * FROM raffles WHERE id=$1 FOR UPDATE', [raffleId])).rows[0];
    need(r, 'not_found', 404);
    need(r.winner_number == null, 'already_drawn', 409);
    const open = (await c.query(
      `SELECT COUNT(*)::int n FROM orders WHERE raffle_id=$1 AND status IN ('reserved','pending')`, [raffleId])).rows[0].n;
    need(open === 0, 'orders_open', 409);
    const tickets = (await c.query(
      `SELECT t.number, t.order_id, o.user_id, o.full_name, o.phone FROM tickets t
       JOIN orders o ON o.id=t.order_id WHERE t.raffle_id=$1 AND o.status='approved' ORDER BY t.number`, [raffleId])).rows;
    need(r.ends_at <= new Date() || tickets.length === r.total_tickets, 'not_ended', 409);
    need(tickets.length > 0, 'no_tickets', 409);
    const w = tickets[randomInt(tickets.length)];
    await c.query('UPDATE raffles SET winner_number=$2, winner_order_id=$3, drawn_at=now() WHERE id=$1',
      [raffleId, w.number, w.order_id]);
    return { w, title: r.title, users: [...new Set(tickets.map((x) => x.user_id).filter(Boolean))] };
  });
  background((async () => {
    for (const id of res.users) {
      await tell(id, id === res.w.user_id ? 'won' : 'drawn', res.title, [res.w.number]);
    }
  })());
  return { number: res.w.number, full_name: res.w.full_name, phone: res.w.phone };
}

export async function broadcast(body) {
  const msg = text(body, 2000, 'bad_text');
  await q('INSERT INTO notifications (body) VALUES ($1)', [msg]);
  const users = await q('SELECT id FROM users');
  background((async () => {
    for (const u of users) await notifier.user(u.id, msg);
  })());
  return users.length;
}

export const addAccount = (b) =>
  one('INSERT INTO accounts (bank, holder, number) VALUES ($1,$2,$3) RETURNING *',
    [text(b.bank, 80, 'bad_account'), text(b.holder, 80, 'bad_account'), text(b.number, 40, 'bad_account')]);

export async function saveSettings(b) {
  const v = { brand: text(b.brand, 60, 'bad_title'), support: optional(b.support, 60), footer: optional(b.footer, 120) };
  for (const [k, val] of Object.entries(v)) {
    await q('INSERT INTO settings VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [k, val]);
  }
}
