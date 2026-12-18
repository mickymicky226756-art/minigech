import pg from 'pg';

// Telegram ids are BIGINT but always fit safely in a JS number.
pg.types.setTypeParser(20, Number);

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX || 5),
});
pool.on('error', (e) => console.error('Database connection error:', e.message));

export const q = async (text, params) => (await pool.query(text, params)).rows;
export const one = async (text, params) => (await q(text, params))[0];

export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id BIGINT PRIMARY KEY,
    first_name TEXT NOT NULL DEFAULT '',
    username TEXT,
    full_name TEXT,
    phone TEXT,
    lang TEXT NOT NULL DEFAULT 'am',
    notif_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS raffles (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    car_name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL CHECK (price > 0),
    total_tickets INTEGER NOT NULL CHECK (total_tickets > 0),
    ends_at TIMESTAMPTZ NOT NULL,
    featured BOOLEAN NOT NULL DEFAULT false,
    active BOOLEAN NOT NULL DEFAULT true,
    stars INTEGER NOT NULL DEFAULT 5 CHECK (stars BETWEEN 0 AND 5),
    winner_number INTEGER,
    winner_order_id INTEGER,
    drawn_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS images (
    id SERIAL PRIMARY KEY,
    raffle_id INTEGER NOT NULL REFERENCES raffles(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data BYTEA NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS images_raffle ON images(raffle_id)`,
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id),
    raffle_id INTEGER NOT NULL REFERENCES raffles(id),
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    numbers INTEGER[] NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'reserved'
      CHECK (status IN ('reserved','pending','approved','rejected','expired')),
    reserved_until TIMESTAMPTZ NOT NULL,
    sender_account TEXT NOT NULL DEFAULT '',
    receipt BYTEA,
    receipt_mime TEXT,
    reject_reason TEXT NOT NULL DEFAULT '',
    decided_by BIGINT,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  // In-person sales recorded by an admin have no Telegram user.
  `ALTER TABLE orders ALTER COLUMN user_id DROP NOT NULL`,
  `CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id)`,
  `CREATE INDEX IF NOT EXISTS orders_raffle_status ON orders(raffle_id, status)`,
  // The primary key is what makes selling the same number twice impossible.
  `CREATE TABLE IF NOT EXISTS tickets (
    raffle_id INTEGER NOT NULL REFERENCES raffles(id),
    number INTEGER NOT NULL,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    PRIMARY KEY (raffle_id, number)
  )`,
  `CREATE INDEX IF NOT EXISTS tickets_order ON tickets(order_id)`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id SERIAL PRIMARY KEY,
    bank TEXT NOT NULL,
    holder TEXT NOT NULL,
    number TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id BIGINT REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at)`,
];

export async function migrate() {
  for (const s of SCHEMA) await pool.query(s);
}

export const DEFAULT_SETTINGS = { brand: 'My Car Ekub', support: '', footer: '' };

export async function getSettings() {
  const rows = await q('SELECT key, value FROM settings');
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
