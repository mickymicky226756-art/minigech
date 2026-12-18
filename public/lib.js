export const tg = window.Telegram?.WebApp;
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fmt = (n) => Number(n).toLocaleString('en-US');

const P = {
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a4 4 0 0 0 3 4M17 6h3v1a4 4 0 0 1-3 4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
  moon: '<path d="M20 14A8 8 0 1 1 10 4a6.500 6.500 0 0 0 10 10z"/>',
  home: '<path d="M3 11l9-8 9 8v10H3zM9 21v-8h6v8"/>',
  ticket: '<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM12 6v2M12 11v2M12 16v2"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M5 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/>',
  users: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16 3.200a4 4 0 0 1 0 7.600M19 15.500a5 5 0 0 1 3 4.500v1"/>',
  fire: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 2-2 0-6 1-10z"/>',
  spark: '<path d="M11 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 3v4M17 5h4"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  right: '<path d="M9 6l6 6-6 6"/>', left: '<path d="M15 6l-6 6 6 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  bank: '<path d="M3 21h18M5 21V9M19 21V9M12 3l9 6H3zM10 21v-8M14 21v-8"/>',
  up: '<path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.500v.1"/>',
  phone: '<path d="M5 3h4l2 5-2.500 2a12 12 0 0 0 5.500 5.500L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  car: '<path d="M3 16v-4l2-1 2-5h10l2 5 2 1v4zM5 11h14"/><circle cx="7" cy="16.500" r="2"/><circle cx="17" cy="16.500" r="2"/>',
};
export const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

export async function api(path, { method = 'GET', json, blob, headers = {} } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: {
      'X-Init-Data': tg?.initData || '',
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(blob ? { 'Content-Type': blob.type } : {}),
      ...headers,
    },
    body: json ? JSON.stringify(json) : blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'server'), { code: data.error || 'server' });
  return data;
}

let timer;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('on'), 3500);
}

export function openSheet(title, body, actions = '', { sub = '', progress = 0 } = {}) {
  $('#sheet').innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="top"><div><h2>${esc(title)}</h2>${sub ? `<span class="mut">${esc(sub)}</span>` : ''}</div>
      <button data-act="close" aria-label="Close">${icon('x')}</button></div>
    ${progress ? `<div class="prog">${[1, 2, 3].map((i) => `<i class="${i <= progress ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="body">${body}</div>${actions ? `<div class="act">${actions}</div>` : ''}</div>`;
}
export const closeSheet = () => { $('#sheet').innerHTML = ''; };

/** Shrinks a photo to a reasonable JPEG so uploads are quick on mobile data. */
export async function shrink(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error())), 'image/jpeg', 0.85));
  } catch {
    throw Object.assign(new Error('bad_image'), { code: 'bad_image' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
