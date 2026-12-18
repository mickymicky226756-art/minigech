import { tg, $, esc, fmt, icon, api, toast, openSheet, closeSheet, shrink } from './lib.js';
import { t, setLang, getLang, errText } from './i18n.js';
import { adminPage, adminActions } from './admin.js';

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* not available */ } },
};
const query = new URLSearchParams(location.search);
export const S = { page: 'home', filter: 'all', data: null, orders: [], search: '', raffle: null, qty: 1, picked: [], taken: new Set(), grid: 0 };
let clockSkew = 0;
const now = () => Date.now() + clockSkew;

/* ---------- data ---------- */
export async function reload() {
  S.data = await api('/home');
  clockSkew = S.data.now - Date.now();
  if (S.raffle) S.raffle = S.data.raffles.find((r) => r.id === S.raffle.id) || null;
}
const isOver = (r) => r.winner_number != null || new Date(r.ends_at) <= now();
const left = (r) => r.total_tickets - r.sold;
const pct = (r) => Math.floor((r.sold / r.total_tickets) * 100);

/* ---------- pieces ---------- */
const badge = (n) => `<span class="n">${n}</span>`;
const pic = (r, inner = '') => `<div class="pic ${r.images.length ? '' : 'none'}">${
  r.images.length ? `<img src="/img/${r.images[0]}" alt="${esc(r.car_name)}">` : icon('car')}${inner}</div>`;
const stars = (r) => (r.stars ? `<span class="stars" aria-hidden="true">${'★'.repeat(r.stars)}</span>` : '');
function parts(r) {
  const s = Math.max(0, Math.floor((new Date(r.ends_at) - now()) / 1000));
  return [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0'));
}
const countdown = (r) => `<div class="cd" data-cd="${r.id}">${
  parts(r).map((n, i) => `<div><b>${n}</b><span>${t('dhms'[i])}</span></div>`).join('<i>:</i>')}</div>`;
const shortLeft = (r) => { const [d, h, m, s] = parts(r); return `${+d}d ${h}:${m}:${s}`; };
const progress = (r) => `<div class="row"><span>${fmt(r.sold)} ${t('sold')}</span><b class="${left(r) ? 'grn' : 'gold'}">${pct(r)}% ${t('full')}</b></div>
  <div class="bar ${left(r) ? '' : 'full'}"><i style="width:${pct(r)}%"></i></div><span class="mut">${fmt(left(r))} ${t('remaining')}</span>`;
const stat = (ic, label, val, c = '') => `<div class="stat"><i class="${c}">${icon(ic)}</i><div><span>${label}</span><b>${val}</b></div></div>`;
const nums = (a) => `<div class="nums">${a.map((n) => `<span>#${n}</span>`).join('')}</div>`;
const buyBtn = (r, big) => {
  const label = isOver(r) ? t('ended') : left(r) ? t('buy') : t('soldout');
  const off = isOver(r) || !left(r);
  return `<button class="btn ${big ? 'big' : ''}" data-act="open" data-id="${r.id}" ${off ? 'disabled' : ''}>${big ? badge(4) : ''}${label}${big || off ? '' : icon('right')}</button>`;
};
const empty = (ic, a, b = '') => `<div class="empty"><i>${icon(ic)}</i><h3>${a}</h3><p>${b}</p></div>`;

/* ---------- pages ---------- */
function homePage() {
  const open = S.data.raffles.filter((r) => r.winner_number == null);
  const won = S.data.raffles.filter((r) => r.winner_number != null).sort((a, b) => (a.drawn_at < b.drawn_at ? 1 : -1));
  const hero = open.find((r) => r.featured);
  const list = open.filter((r) => r !== hero);
  if (S.filter === 'popular') list.sort((a, b) => pct(b) - pct(a));
  if (S.filter === 'newest') list.sort((a, b) => b.id - a.id);
  const chip = (k, ic) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-act="filter" data-k="${k}">${icon(ic)}${t(k)}</button>`;
  return `
  ${hero ? `<section class="hero">${pic(hero, `<span class="tag">${icon('fire')}${t('featured')}</span>${stars(hero)}`)}
    <div class="in"><h1>${esc(hero.car_name)}</h1><p class="col">${esc(hero.color)}</p>
    <p class="mut" style="margin-top:14px">${t('left_time')}</p>${countdown(hero)}${progress(hero)}
    <div class="foot">${stat('users', t('participants'), fmt(hero.participants), 'g')}${buyBtn(hero, true)}</div></div></section>` : ''}
  ${open.length ? `<div class="chips">${chip('all', 'spark')}${chip('popular', 'fire')}${chip('newest', 'trend')}</div>` : empty('car', t('none'), t('none2'))}
  ${list.length ? `<div class="row"><h2>${t('running')}</h2><span class="mut">${list.length} ${t('avail')}</span></div>` : ''}
  ${list.map((r) => {
    const soon = !isOver(r) && new Date(r.ends_at) - now() < 3 * 864e5;
    return `<article class="card"><button class="tap" data-act="open" data-id="${r.id}">${pic(r, `${soon ? `<span class="tag">${t('ending')}</span>` : ''}
      <span class="tag r">${icon('clock')}<span data-short="${r.id}">${isOver(r) ? t('ended') : shortLeft(r)}</span></span>`)}</button>
      <div class="in"><h3>${esc(r.title)}</h3><p class="mut" style="margin-bottom:10px">${esc(r.car_name)}</p>${progress(r)}
      <div class="foot">${stat('ticket', t('ticket'), `<span class="gold" style="display:inline;font-size:15px">${fmt(r.price)} Birr</span>`)}${stat('users', t('participants'), fmt(r.participants), 'g')}${buyBtn(r)}</div></div></article>`;
  }).join('')}
  ${won.length ? `<h2 style="margin-top:26px">${t('winners')}</h2>${won.map((r) => `<div class="card in row"><div><h3>${esc(r.title)}</h3>
    <p class="mut">${esc(r.car_name)}${r.winner_name ? ` · ${esc(r.winner_name)}` : ''}</p></div><div class="nums"><span>🏆 #${r.winner_number}</span></div></div>`).join('')}` : ''}`;
}

function detailPage() {
  const r = S.raffle;
  const off = isOver(r) || !left(r);
  const gallery = r.images.length
    ? `<div class="pic"><div class="gal">${r.images.map((i) => `<img src="/img/${i}" alt="${esc(r.car_name)}">`).join('')}</div>` : `<div class="pic none">${icon('car')}`;
  return `<div class="detail">${gallery}<button class="back" data-act="home" aria-label="${t('back')}">${icon('left')}</button>${stars(r)}</div>
  <h1>${esc(r.car_name)}</h1><p class="col">${esc(r.color)}</p>
  ${r.description ? `<p class="mut msg" style="margin-top:8px">${esc(r.description)}</p>` : ''}
  <div class="card in"><p class="mut">${t('left_time')}</p>${countdown(r)}</div>
  <div class="card in">${progress(r)}<div class="two">${stat('ticket', t('total_tickets'), fmt(r.total_tickets))}${stat('users', t('participants'), fmt(r.participants), 'g')}</div></div>
  <div class="card in"><div class="row"><div><span class="mut">${t('price')}</span><h2 class="gold">${fmt(r.price * S.qty)} Birr</h2></div>
    <div class="step"><button data-act="qty" data-v="-1" aria-label="-">−</button><span>${S.qty}</span><button data-act="qty" data-v="1" aria-label="+">+</button></div></div>
    ${S.picked.length ? nums(S.picked) : ''}
    ${off ? `<button class="btn big w" style="margin-top:14px" disabled>${isOver(r) ? t('ended') : t('soldout')}</button>`
    : `<button class="btn big out w" style="margin-top:14px" data-act="picker">${badge(5)}${t('choose')}</button>
      <div class="two"><button class="btn big" data-act="quick">${icon('bolt')}${t('quick')}</button>
      <button class="btn big" data-act="checkout" ${S.picked.length === S.qty ? '' : 'disabled'}>${badge(7)}${t('select')}</button></div>`}
  </div></div>`;
}

function ticketsPage() {
  const key = S.search.replace(/\D/g, '').replace(/^0/, '');
  const list = S.orders.filter((o) => !key || o.phone.includes(key));
  const count = (st) => list.filter((o) => !st || o.status === st).reduce((n, o) => n + o.numbers.length, 0);
  return `<h1>${t('my')}</h1><p class="mut">${t('my2')}</p>
  <form data-form="search" class="row" style="margin-top:10px"><input name="q" inputmode="tel" aria-label="${t('phone')}" value="${esc(S.search)}" placeholder="2519..." style="margin:0">
    <button class="btn">${t('search')}</button></form>
  <div class="three"><div class="box g"><b>${count('approved')}</b>${t('active')}</div><div class="box"><b>${count('pending')}</b>${t('pending')}</div>
    <div class="box"><b>${count('approved') + count('pending')}</b>${t('total')}</div></div>
  ${list.map((o) => `<div class="card in"><div class="tk">${o.image ? `<img src="/img/${o.image}" alt="">` : ''}<div><div class="row"><h3>${esc(o.title)}</h3>
    <span class="st ${o.status}">${t(o.status)}</span></div><span class="mut">${esc(o.car_name)} · ${fmt(o.amount)} Birr</span></div></div>${nums(o.numbers)}
    ${o.status === 'rejected' && o.reject_reason ? `<p class="mut">${esc(o.reject_reason)}</p>` : ''}
    ${o.winner_number != null ? `<p style="margin-top:8px">🏆 ${t('won_no')}: <b class="gold">#${o.winner_number}</b></p>` : ''}</div>`).join('') || empty('ticket', t('no_tk'), t('no_tk2'))}`;
}

function profilePage() {
  const { me, settings } = S.data;
  const sup = settings.support.replace(/^@/, '');
  return `<div class="phone"><i>${icon('phone')}</i><div>${t('user_phone')}<b>${esc(me.phone || t('no_phone'))}</b></div></div>
  <button class="btn alt w" data-act="sharePhone">${t('share')}</button>
  ${/^\w{4,}$/.test(sup) ? `<button class="btn alt w" style="margin-top:10px" data-act="support" data-u="${sup}">${t('support')} @${sup}</button>` : ''}
  <p class="foottxt">© ${new Date().getFullYear()} ${esc(settings.brand)}. ${t('rights')}<br>${esc(settings.footer)}</p>`;
}

/* ---------- render ---------- */
export function render() {
  const { me, settings, unread } = S.data;
  document.title = settings.brand;
  const L = { am: 'Amharic', om: 'Oromo', en: 'English' };
  $('#header').innerHTML = `<span class="logo">${icon('trophy')}</span><span class="brand">${esc(settings.brand)}</span>
    <select class="lang" id="lang" aria-label="Language">${Object.keys(L).map((k) => `<option value="${k}" ${k === getLang() ? 'selected' : ''}>${L[k]}</option>`).join('')}</select>
    <button class="ib" data-act="bell" aria-label="${t('notifs')}">${icon('bell')}${unread ? '<i class="dot"></i>' : ''}</button>
    <button class="ib" data-act="theme" aria-label="Light / dark">${icon(document.body.classList.contains('light') ? 'moon' : 'sun')}</button>`;
  const tabs = [['home', 'home'], ['tickets', 'ticket'], ['profile', 'user'], ...(me.admin ? [['admin', 'gear']] : [])];
  $('#nav').innerHTML = tabs.map(([p, ic]) => `<button class="${S.page === p || (p === 'home' && S.page === 'detail') ? 'on' : ''}" data-act="go" data-p="${p}">${icon(ic)}${p === 'admin' ? 'Admin' : t(p)}</button>`).join('');
  if (S.page === 'detail' && !S.raffle) S.page = 'home';
  $('#main').innerHTML = { home: homePage, detail: detailPage, tickets: ticketsPage, profile: profilePage, admin: adminPage }[S.page]();
  if (tg?.BackButton) S.page === 'detail' ? tg.BackButton.show() : tg.BackButton.hide();
}

export async function go(page) {
  if (page === 'admin' && !S.data.me.admin) page = 'home';
  if (page === 'tickets') S.orders = await api('/orders');
  if (page === 'admin') await adminActions.load();
  if (page === 'home' || page === 'profile') await reload();
  S.page = page;
  render();
  scrollTo(0, 0);
}

setInterval(() => {
  if (!S.data) return;
  const find = (id) => S.data.raffles.find((r) => r.id === +id);
  for (const el of document.querySelectorAll('[data-cd]')) {
    const r = find(el.dataset.cd);
    if (r) parts(r).forEach((n, i) => { el.querySelectorAll('b')[i].textContent = n; });
  }
  for (const el of document.querySelectorAll('[data-short]')) {
    const r = find(el.dataset.short);
    if (r) el.textContent = isOver(r) ? t('ended') : shortLeft(r);
  }
}, 1000);

/* ---------- number picker ---------- */
const PER = 100;
const loadTaken = async () => { S.taken = new Set(await api(`/raffles/${S.raffle.id}/taken`)); S.picked = S.picked.filter((n) => !S.taken.has(n)); };
function gridHtml() {
  const from = S.grid * PER + 1;
  const to = Math.min(from + PER - 1, S.raffle.total_tickets);
  let g = '';
  for (let n = from; n <= to; n++) g += `<button data-act="num" data-n="${n}" class="${S.picked.includes(n) ? 'on' : ''}" ${S.taken.has(n) ? 'disabled' : ''}>${n}</button>`;
  return `<div class="row"><button class="btn alt sm" data-act="grid" data-v="-1" aria-label="${t('back')}" ${from === 1 ? 'disabled' : ''}>${icon('left')}</button>
    <b>${from} – ${to}</b><button class="btn alt sm" data-act="grid" data-v="1" aria-label="${t('next')}" ${to === S.raffle.total_tickets ? 'disabled' : ''}>${icon('right')}</button></div><div class="grid">${g}</div>`;
}
function showPicker() {
  openSheet(t('choose'), `<input id="find" inputmode="numeric" placeholder="${t('find')} (1 – ${S.raffle.total_tickets})" aria-label="${t('find')}" style="margin:0 0 12px"><div id="grid">${gridHtml()}</div>`,
    `<button class="btn big" id="pickDone" data-act="picked">${badge(6)}${t('done')} (${S.picked.length}/${S.qty})</button>`);
}
function refreshGrid() {
  $('#grid').innerHTML = gridHtml();
  $('#pickDone').innerHTML = `${badge(6)}${t('done')} (${S.picked.length}/${S.qty})`;
}

/* ---------- checkout ---------- */
let C = null;
const summary = () => `<div class="card in" style="margin-top:0"><h3>${esc(S.raffle.title)}</h3><p class="mut">${S.picked.length} × ${fmt(S.raffle.price)} Birr</p>
  <h2 class="gold">${fmt(C.order?.amount ?? S.picked.length * S.raffle.price)} Birr</h2>${nums(S.picked)}</div>`;
function showCheckout() {
  const step = t('step', { a: C.step });
  const back = `<button class="btn big alt" data-act="coBack">${t('back')}</button>`;
  if (C.step === 1) {
    openSheet(t('checkout'), `${summary()}<form data-form="buyer" id="buyer">
      <label>${t('name')}<input name="full_name" maxlength="100" autocomplete="name" placeholder="${t('name_ph')}" value="${esc(C.name)}"></label>
      <label>${t('phone')}<input name="phone" inputmode="tel" autocomplete="tel" placeholder="2519..." value="${esc(C.phone)}"></label></form>`,
    `<button class="btn big" form="buyer">${badge(8)}${t('next')}${icon('right')}</button>`, { sub: step, progress: 1 });
  } else if (C.step === 2) {
    const until = new Date(C.order.reserved_until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const acc = S.data.accounts;
    openSheet(t('checkout'), `<p class="mut">${t('hold', { a: until })}</p><h2 class="gold" style="margin:6px 0 12px">${fmt(C.order.amount)} Birr</h2>
      <p class="mut">${t('pay_to')}</p>${acc.map((a) => `<button class="acc" data-act="copy" data-v="${esc(a.number)}"><i>${icon('bank')}</i><div><b>${esc(a.bank)}</b><br><span class="mut">${esc(a.holder)}</span></div><code>${esc(a.number)}</code></button>`).join('') || `<p class="warn">${t('no_acc')}</p>`}
      <p class="mut" style="margin-top:14px">${t('proof')}</p><label class="drop"><input type="file" id="receipt" accept="image/png,image/jpeg">
      ${C.preview ? `<img src="${C.preview}" alt="${t('proof')}">` : `${icon('up')}<h3>${t('upload')}</h3><span class="mut">${t('upload2')}</span>`}</label>
      <label>${t('sender')}<input id="sender" maxlength="60" placeholder="${t('sender_ph')}" value="${esc(C.sender)}"></label>
      <p class="warn">${icon('info')}${t('warn')}</p>`,
    `${back}<button class="btn big" data-act="coNext" ${C.blob ? '' : 'disabled'}>${badge(9)}${t('next')}${icon('right')}</button>`, { sub: step, progress: 2 });
  } else {
    openSheet(t('check'), `${summary()}<p>${esc(C.name)}<br><span class="mut">${esc(C.phone)}</span></p><p style="text-align:center"><img src="${C.preview}" alt="${t('proof')}" style="max-width:100%;max-height:260px;border-radius:12px;margin-top:12px"></p>`,
      `${back}<button class="btn big" data-act="coSend">${badge(10)}${t('submit')}</button>`, { sub: step, progress: 3 });
  }
}

/* ---------- actions ---------- */
const open = async (id) => {
  S.raffle = S.data.raffles.find((r) => r.id === id);
  S.qty = 1; S.picked = []; S.grid = 0; S.page = 'detail';
  render(); scrollTo(0, 0);
};
const actions = {
  ...adminActions,
  close: closeSheet,
  go: (d) => go(d.p),
  home: () => go('home'),
  filter: (d) => { S.filter = d.k; render(); },
  open: (d) => open(+d.id),
  theme: () => { store.set('theme', document.body.classList.toggle('light') ? 'light' : 'dark'); render(); },
  async bell() {
    const list = await api('/notifications');
    S.data.unread = 0; render();
    openSheet(t('notifs'), list.map((n) => `<div class="card in"><p class="msg">${esc(n.body)}</p><span class="mut">${new Date(n.created_at).toLocaleString('en-GB')}</span></div>`).join('') || empty('bell', t('no_n')));
  },
  qty(d) {
    S.qty = Math.min(S.data.max, Math.max(1, S.qty + +d.v), Math.max(1, left(S.raffle)));
    S.picked = S.picked.slice(0, S.qty);
    render();
  },
  async picker() { await loadTaken(); showPicker(); },
  async quick() {
    await loadTaken();
    const free = [];
    for (let n = 1; n <= S.raffle.total_tickets; n++) if (!S.taken.has(n)) free.push(n);
    if (free.length < S.qty) return toast(t('soldout'));
    S.picked = [];
    while (S.picked.length < S.qty) S.picked.push(...free.splice(Math.floor(Math.random() * free.length), 1));
    S.picked.sort((a, b) => a - b);
    render();
  },
  grid(d) { S.grid += +d.v; refreshGrid(); },
  num(d) {
    const n = +d.n;
    if (S.picked.includes(n)) S.picked = S.picked.filter((x) => x !== n);
    else { if (S.picked.length >= S.qty) S.picked.shift(); S.picked.push(n); }
    refreshGrid();
  },
  picked() { S.picked.sort((a, b) => a - b); closeSheet(); render(); },
  checkout() { C = { step: 1, name: S.data.me.name, phone: S.data.me.phone, sender: '' }; showCheckout(); },
  coBack() { C.step--; showCheckout(); },
  coNext() { C.sender = $('#sender').value; C.step = 3; showCheckout(); },
  async coSend() {
    await api(`/orders/${C.order.id}/receipt`, { method: 'POST', blob: C.blob, headers: { 'X-Sender': encodeURIComponent(C.sender) } });
    URL.revokeObjectURL(C.preview);
    C = null;
    tg?.HapticFeedback?.notificationOccurred('success');
    await go('tickets');
    openSheet(t('sent'), empty('ticket', t('sent'), t('sent2')), `<button class="btn big" data-act="close">${t('done')}</button>`);
  },
  async copy(d) { await navigator.clipboard.writeText(d.v); toast(`${t('copied')}: ${d.v}`); },
  sharePhone() {
    if (!tg?.requestContact) return;
    tg.requestContact(async (ok) => {
      // The number arrives through the bot chat, so wait for it briefly.
      for (let i = 0; ok && i < 8; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const me = await api('/me').catch(() => ({}));
        if (me.phone && me.phone !== S.data.me.phone) { S.data.me.phone = me.phone; if (S.page === 'profile') render(); return; }
      }
    });
  },
  support: (d) => tg.openTelegramLink(`https://t.me/${d.u}`),
  retry: () => boot(),
};
const forms = {
  search(f) { S.search = f.q.value; render(); },
  async buyer(f) {
    C.name = f.full_name.value.trim(); C.phone = f.phone.value.trim();
    // Going back and forth keeps the same hold unless something changed.
    const key = JSON.stringify([C.name, C.phone, S.picked]);
    if (C.key !== key) {
      try {
        C.order = await api('/orders', { method: 'POST', json: { raffle_id: S.raffle.id, numbers: S.picked, full_name: C.name, phone: C.phone } });
      } catch (e) {
        if (e.code === 'numbers_taken') { closeSheet(); await loadTaken(); render(); }
        throw e;
      }
      C.key = key;
      Object.assign(S.data.me, { name: C.name, phone: C.phone });
    }
    C.step = 2; showCheckout();
  },
};

async function run(fn, btn) {
  if (btn?.dataset.busy) return;
  if (btn) btn.dataset.busy = '1';
  try { await fn(); } catch (e) {
    console.error(e);
    toast(S.page === 'admin' ? adminActions.error(e.code) : errText(e.code));
  } finally { if (btn) delete btn.dataset.busy; }
}
document.addEventListener('click', (e) => {
  if (e.target.id === 'sheet' && !C) return closeSheet();
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) run(() => actions[b.dataset.act](b.dataset, b), b);
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  run(() => (forms[f.dataset.form] || adminActions.forms[f.dataset.form])(f), f);
});
document.addEventListener('change', (e) => run(async () => {
  if (e.target.id === 'lang') { setLang(e.target.value); render(); await api('/lang', { method: 'POST', json: { lang: e.target.value } }); }
  if (e.target.id === 'receipt' && e.target.files[0]) {
    C.sender = $('#sender').value;
    C.blob = await shrink(e.target.files[0]);
    if (C.preview) URL.revokeObjectURL(C.preview);
    C.preview = URL.createObjectURL(C.blob);
    showCheckout();
  }
  if (e.target.id === 'carTotal') adminActions.drawMarks();
  if (e.target.id === 'carPhotos') await adminActions.addPhotos(e.target);
}));
document.addEventListener('input', (e) => {
  if (e.target.id === 'find') {
    const n = +e.target.value;
    if (Number.isInteger(n) && n >= 1 && n <= S.raffle.total_tickets) { S.grid = Math.floor((n - 1) / PER); refreshGrid(); }
  }
});

/* ---------- start ---------- */
async function boot() {
  if (!tg?.initData) { $('#main').innerHTML = empty('info', t('open_tg')); return; }
  try {
    await reload();
    const want = query.get('lang');
    if (want && want !== S.data.me.lang) { await api('/lang', { method: 'POST', json: { lang: want } }); S.data.me.lang = want; }
    setLang(S.data.me.lang);
    await go(query.get('page') === 'admin' ? 'admin' : 'home');
  } catch (e) {
    $('#main').innerHTML = empty('info', errText(e.code)) + `<button class="btn w" data-act="retry">${t('retry')}</button>`;
  }
}
if (store.get('theme') === 'light') document.body.classList.add('light');
setLang(query.get('lang') || 'am');
tg?.ready(); tg?.expand();
tg?.setHeaderColor?.('#101010');
tg?.BackButton?.onClick(() => run(() => go('home')));
boot();
