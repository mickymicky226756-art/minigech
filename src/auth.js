import crypto from 'node:crypto';

const MAX_AGE_SECONDS = 24 * 60 * 60;

export const adminIds = () =>
  new Set((process.env.ADMIN_IDS || '').split(',').map((s) => Number(s.trim())).filter(Boolean));

export const isAdmin = (id) => adminIds().has(Number(id));

/** Checks Telegram's signature on the mini app's initData. Returns the user, or null. */
export function verifyInitData(initData, botToken, now = Date.now() / 1000) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  params.delete('hash');
  const check = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const want = crypto.createHmac('sha256', secret).update(check).digest();
  const got = Buffer.from(hash, 'hex');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  const age = now - Number(params.get('auth_date'));
  if (!(age < MAX_AGE_SECONDS)) return null;
  try {
    const user = JSON.parse(params.get('user'));
    return Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}
