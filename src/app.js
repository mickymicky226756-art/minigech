import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q, one, getSettings } from './db.js';
import { verifyInitData, isAdmin } from './auth.js';
import * as S from './service.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const id = (req) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 31 - 1) throw new S.AppError('not_found', 404);
  return n;
};
const upload = express.raw({ type: ['image/jpeg', 'image/png'], limit: '10mb' });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.get('/health', (_req, res) => res.send('ok'));
  app.use(express.static(publicDir));

  app.get('/img/:id', h(async (req, res) => {
    const i = await one('SELECT mime, data FROM images WHERE id=$1', [id(req)]);
    if (!i) return res.sendStatus(404);
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(i.mime).send(i.data);
  }));

  /* ---- everything under /api needs a valid Telegram signature ---- */
  const api = express.Router();
  api.use(h(async (req, _res, next) => {
    const user = verifyInitData(req.get('X-Init-Data') || '', process.env.BOT_TOKEN);
    if (!user) throw new S.AppError('unauthorized', 401);
    req.user = await S.upsertUser(user);
    next();
  }));
  api.use(express.json({ limit: '1mb' }));

  api.get('/home', h(async (req, res) => {
    const u = req.user;
    const [raffles, accounts, settings, unread] = await Promise.all([
      S.listRaffles(),
      q('SELECT * FROM accounts ORDER BY id'),
      getSettings(),
      one(`SELECT COUNT(*)::int n FROM notifications
           WHERE (user_id=$1 OR user_id IS NULL) AND created_at > $2`, [u.id, u.notif_seen_at]),
    ]);
    res.json({
      me: { id: u.id, name: u.full_name || '', phone: u.phone || '', lang: u.lang, admin: isAdmin(u.id) },
      raffles, accounts, settings, unread: unread.n, max: S.MAX_PER_ORDER, now: Date.now(),
    });
  }));
  api.post('/lang', h(async (req, res) => { await S.setLang(req.user.id, req.body.lang); res.json({}); }));
  api.get('/me', (req, res) => res.json({ phone: req.user.phone || '' }));
  api.get('/raffles/:id/taken', h(async (req, res) => res.json(await S.takenNumbers(id(req)))));
  api.get('/orders', h(async (req, res) => res.json(await S.myOrders(req.user.id))));
  api.post('/orders', h(async (req, res) => res.json(await S.createOrder(req.user.id, req.body))));
  api.post('/orders/:id/receipt', upload, h(async (req, res) => {
    let sender = '';
    try { sender = decodeURIComponent(req.get('X-Sender') || ''); } catch { /* ignore bad header */ }
    await S.submitReceipt(req.user.id, id(req), req.body, sender);
    res.json({});
  }));
  api.get('/notifications', h(async (req, res) => {
    const rows = await q(
      `SELECT id, body, created_at FROM notifications
       WHERE (user_id=$1 OR user_id IS NULL) AND created_at >= $2 ORDER BY id DESC LIMIT 50`,
      [req.user.id, req.user.created_at]);
    await q('UPDATE users SET notif_seen_at=now() WHERE id=$1', [req.user.id]);
    res.json(rows);
  }));

  /* ---- admin only ---- */
  const admin = express.Router();
  admin.use((req, _res, next) => next(isAdmin(req.user.id) ? undefined : new S.AppError('forbidden', 403)));
  admin.get('/raffles', h(async (_req, res) => res.json(await S.listRaffles({ admin: true }))));
  admin.post('/raffles', h(async (req, res) => res.json(await S.saveRaffle(null, req.body))));
  admin.put('/raffles/:id', h(async (req, res) => res.json(await S.saveRaffle(id(req), req.body))));
  admin.delete('/raffles/:id', h(async (req, res) => { await S.deleteRaffle(id(req)); res.json({}); }));
  admin.get('/raffles/:id/numbers', h(async (req, res) => res.json(await S.raffleNumbers(id(req)))));
  admin.post('/raffles/:id/numbers', h(async (req, res) => { await S.markNumbers(req.user.id, id(req), req.body); res.json({}); }));
  admin.post('/raffles/:id/draw', h(async (req, res) => res.json(await S.drawWinner(id(req)))));
  admin.post('/raffles/:id/images', upload, h(async (req, res) => {
    const mime = S.imageMime(req.body);
    res.json(await one('INSERT INTO images (raffle_id, mime, data) VALUES ($1,$2,$3) RETURNING id', [id(req), mime, req.body]));
  }));
  admin.delete('/images/:id', h(async (req, res) => { await q('DELETE FROM images WHERE id=$1', [id(req)]); res.json({}); }));
  admin.get('/orders', h(async (req, res) => {
    const s = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    res.json(await S.listOrders(s));
  }));
  admin.get('/orders/:id/receipt', h(async (req, res) => {
    const o = await S.orderDetails(id(req));
    if (!o?.receipt) return res.sendStatus(404);
    res.set('Cache-Control', 'private, no-store').type(o.receipt_mime).send(o.receipt);
  }));
  admin.post('/orders/:id/approve', h(async (req, res) => { await S.decideOrder(req.user.id, id(req), true); res.json({}); }));
  admin.post('/orders/:id/reject', h(async (req, res) => { await S.decideOrder(req.user.id, id(req), false, req.body.reason); res.json({}); }));
  admin.post('/accounts', h(async (req, res) => res.json(await S.addAccount(req.body))));
  admin.delete('/accounts/:id', h(async (req, res) => { await q('DELETE FROM accounts WHERE id=$1', [id(req)]); res.json({}); }));
  admin.put('/settings', h(async (req, res) => { await S.saveSettings(req.body); res.json({}); }));
  admin.post('/broadcast', h(async (req, res) => res.json({ count: await S.broadcast(req.body.text) })));
  admin.get('/stats', h(async (_req, res) => res.json(await one(`SELECT
    (SELECT COUNT(*)::int FROM users) users,
    (SELECT COUNT(*)::int FROM orders WHERE status='pending') pending,
    (SELECT COALESCE(SUM(cardinality(numbers)),0)::int FROM orders WHERE status='approved') sold,
    (SELECT COALESCE(SUM(amount),0)::bigint FROM orders WHERE status='approved') income`))));
  api.use('/admin', admin);
  app.use('/api', api);

  app.use((e, _req, res, _next) => {
    if (e instanceof S.AppError) return res.status(e.status).json({ error: e.message });
    if (e.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
    if (e.status >= 400 && e.status < 500) return res.status(e.status).json({ error: 'bad_request' });
    if (e.code === '23503') return res.status(404).json({ error: 'not_found' });
    console.error(e);
    res.status(500).json({ error: 'server' });
  });
  return app;
}
