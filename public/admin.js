// Admin panel. Hidden from users, and every request is checked again on the server.
import { $, esc, fmt, api, toast, openSheet, closeSheet, shrink } from './lib.js';
import { S, reload, render } from './app.js';

const A = { tab: 'orders', status: 'pending', orders: [], raffles: [], stats: {}, car: null };
let receiptUrls = [];
const ERR = {
  bad_title: 'Enter a title.', bad_car_name: 'Enter the car name.', bad_price: 'Enter a valid price.', bad_total: 'Tickets must be 1 to 100,000.',
  bad_date: 'Choose the end date and time.', bad_account: 'Fill in bank, holder and number.', bad_text: 'Write a message first.', bad_image: 'Use a PNG or JPG photo.',
  already_drawn: 'The winner was already drawn, so this cannot change.', total_below_sold: 'A higher ticket number is already taken.',
  has_orders: 'This car has sold numbers. Edit it and turn off "Visible" instead.', already_decided: 'This order was already handled.',
  orders_open: 'Approve or reject all orders first. Unpaid holds must also run out.', not_ended: 'The raffle has not ended or sold out yet.',
  numbers_taken: 'Someone just took one of those numbers. It was removed from your list; check it and save again.', bad_numbers: 'Check the numbers. Use 1 to the total, like 1-50, 77, 120.', bad_phone: 'Enter a valid phone number, or leave it empty.',
  no_tickets: 'There are no approved tickets.', forbidden: 'You are not an admin.', too_large: 'The photo is larger than 10MB.',
};
const pad = (n) => String(n).padStart(2, '0');
const toLocal = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const when = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const ask = (title, body, act, id, label, cls) => openSheet(title, body,
  `<button class="btn big alt" data-act="close">Cancel</button><button class="btn big ${cls}" data-act="${act}" data-id="${id}">${label}</button>`);

async function load() {
  const list = [api('/admin/stats'), api('/admin/raffles'), api(`/admin/orders?status=${A.status}`), reload()];
  [A.stats, A.raffles, A.orders] = await Promise.all(list);
}
const refresh = async () => { await load(); render(); };

const tabs = {
  orders: () => `<div class="chips">${['pending', 'approved', 'rejected'].map((s) => `<button class="chip ${A.status === s ? 'on' : ''}" data-act="aStatus" data-s="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>
    ${A.orders.map((o) => `<div class="card in"><div class="row"><h3>#${o.id} ${esc(o.title)}</h3><b class="gold">${fmt(o.amount)} Birr</b></div>
      <p>${esc(o.full_name || 'No name')}${o.in_person ? ' · <b class="grn">In person</b>' : ''}${o.username ? ` · @${esc(o.username)}` : ''}<br>${esc(o.phone)}</p><p class="mut">${when(o.created_at)}${o.sender_account ? ` · from ${esc(o.sender_account)}` : ''}</p>
      <div class="nums">${o.numbers.map((n) => `<span>#${n}</span>`).join('')}</div>${o.reject_reason ? `<p class="mut">Reason: ${esc(o.reject_reason)}</p>` : ''}
      <div class="acts">${o.in_person ? '' : `<button class="btn sm alt" data-act="aReceipt" data-id="${o.id}">View receipt</button>`}
      ${o.status === 'pending' ? `<button class="btn sm grn" data-act="aApprove" data-id="${o.id}">Approve</button><button class="btn sm red" data-act="aReject" data-id="${o.id}">Reject</button>` : ''}</div></div>`).join('') || '<div class="empty">No orders here.</div>'}`,
  cars: () => `<button class="btn big w" data-act="aCar">+ Add a car</button>
    ${A.raffles.map((r) => `<div class="card in"><div class="tk">${r.images[0] ? `<img src="/img/${r.images[0]}" alt="">` : ''}<div><h3>${esc(r.title)}</h3>
      <p class="mut">${esc(r.car_name)} · ${fmt(r.price)} Birr</p><p class="mut">Ends ${when(r.ends_at)}</p></div></div>
      <p style="margin-top:8px">${fmt(r.sold)} / ${fmt(r.total_tickets)} sold${r.pending ? ` · ${r.pending} to check` : ''}${r.featured ? ' · Featured' : ''}${r.active ? '' : ' · Hidden'}</p>
      ${r.winner_number != null ? `<p class="gold"><b>🏆 #${r.winner_number} ${esc(r.winner_name || 'Sold in person, no name saved')}</b></p>` : ''}
      <div class="acts"><button class="btn sm alt" data-act="aCar" data-id="${r.id}">Edit</button>
      ${r.winner_number == null ? `<button class="btn sm alt" data-act="aDay" data-id="${r.id}" data-v="-1">−1 day</button><button class="btn sm alt" data-act="aDay" data-id="${r.id}" data-v="1">+1 day</button>
      <button class="btn sm" data-act="aDraw" data-id="${r.id}">Draw winner</button>` : ''}<button class="btn sm red" data-act="aDelete" data-id="${r.id}">Delete</button></div></div>`).join('')}`,
  payments: () => `<form class="card in" data-form="account"><h3>Add a payment account</h3><label>Bank or wallet<input name="bank" required placeholder="Telebirr"></label>
    <label>Account holder<input name="holder" required></label><label>Account number<input name="number" required></label><button class="btn w" style="margin-top:14px">Add account</button></form>
    ${S.data.accounts.map((a) => `<div class="card in row"><div><h3>${esc(a.bank)}</h3><p class="mut">${esc(a.holder)}<br>${esc(a.number)}</p></div><button class="btn sm red" data-act="aDelAcc" data-id="${a.id}">Delete</button></div>`).join('')}`,
  settings: () => `<form class="card in" data-form="settings"><h3>App settings</h3><label>Business name<input name="brand" required maxlength="60" value="${esc(S.data.settings.brand)}"></label>
    <label>Support username<input name="support" placeholder="@username" value="${esc(S.data.settings.support)}"></label><label>Footer text<input name="footer" maxlength="120" value="${esc(S.data.settings.footer)}"></label>
    <button class="btn w" style="margin-top:14px">Save</button></form>
    <form class="card in" data-form="broadcast"><h3>Message all users</h3><label>Message<textarea name="text" rows="4" maxlength="2000"></textarea></label><button class="btn w" style="margin-top:14px">Review message</button></form>`,
};

export function adminPage() {
  const s = A.stats;
  return `<h1>Admin</h1><div class="two"><div class="box"><b>${fmt(s.pending)}</b>Orders to check</div><div class="box g"><b>${fmt(s.sold)}</b>Tickets confirmed</div>
    <div class="box g"><b>${fmt(s.income)}</b>Birr confirmed</div><div class="box"><b>${fmt(s.users)}</b>Users</div></div>
    <div class="chips" style="margin-top:18px">${Object.keys(tabs).map((k) => `<button class="chip ${A.tab === k ? 'on' : ''}" data-act="aTab" data-t="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>${tabs[A.tab]()}`;
}

/* ---------- numbers sold in person ---------- */
const PER = 100;
const formTotal = () => { const n = +$('#carTotal').value; return Number.isInteger(n) && n > 0 && n <= 100000 ? n : 0; };
async function loadMarks(id) {
  const d = id ? await api(`/admin/raffles/${id}/numbers`) : { app: [], in_person: [] };
  A.marks = { app: new Set(d.app), saved: new Set(d.in_person.flatMap((o) => o.numbers)), buyers: d.in_person, add: new Set(), remove: new Set(), page: 0 };
}
function drawMarks() {
  const box = $('#marks');
  if (!box) return;
  const M = A.marks;
  const total = formTotal();
  if (!total) { box.innerHTML = '<p class="mut" style="margin-top:8px">Enter the total tickets first.</p>'; return; }
  M.page = Math.min(Math.max(0, M.page), Math.ceil(total / PER) - 1);
  const from = M.page * PER + 1;
  const to = Math.min(from + PER - 1, total);
  let g = '';
  for (let n = from; n <= to; n++) {
    const on = M.add.has(n) || (M.saved.has(n) && !M.remove.has(n));
    g += `<button type="button" data-act="aMark" data-n="${n}" class="${on ? 'on' : ''}" aria-pressed="${on}" ${M.app.has(n) ? 'disabled' : ''}>${n}</button>`;
  }
  box.innerHTML = `<p style="margin:10px 0"><b class="gold">${fmt(M.saved.size - M.remove.size + M.add.size)}</b> in person · ${fmt(M.app.size)} in the app${M.add.size ? ` · <b class="grn">+${M.add.size} new</b>` : ''}${M.remove.size ? ` · <b style="color:var(--red)">−${M.remove.size} to free</b>` : ''}</p>
    <div class="row"><button type="button" class="btn alt sm" data-act="aMarkPage" data-v="-1" aria-label="Previous numbers" ${from === 1 ? 'disabled' : ''}>‹</button><b>${from} – ${to}</b>
    <button type="button" class="btn alt sm" data-act="aMarkPage" data-v="1" aria-label="Next numbers" ${to === total ? 'disabled' : ''}>›</button></div><div class="grid">${g}</div>`;
}
/** Adds what is typed in the box, e.g. "1-50, 77". Returns how many were skipped because they are taken. */
function addTyped() {
  const el = $('#markText');
  const bad = () => Object.assign(new Error('bad_numbers'), { code: 'bad_numbers' });
  const total = formTotal();
  const list = [];
  for (const part of el.value.replace(/\s*[-–]\s*/g, '-').split(/[\s,;]+/).filter(Boolean)) {
    const m = /^#?(\d+)(?:-#?(\d+))?$/.exec(part);
    if (!m) throw bad();
    const a = +m[1];
    const b = +(m[2] || m[1]);
    if (a < 1 || b < a || b > total) throw bad();
    for (let n = a; n <= b; n++) list.push(n);
  }
  let skipped = 0;
  for (const n of list) {
    if (A.marks.app.has(n)) skipped++;
    else if (A.marks.saved.has(n)) A.marks.remove.delete(n);
    else A.marks.add.add(n);
  }
  if (list.length) A.marks.page = Math.floor((list[0] - 1) / PER);
  el.value = '';
  drawMarks();
  return skipped;
}
const buyersHtml = () => A.marks.buyers.map((o) => `<div class="card in" style="margin:8px 0"><b>${esc(o.full_name || 'No name')}</b> <span class="mut">${esc(o.phone)}</span>
  <div class="nums">${o.numbers.slice(0, 30).map((n) => `<span>#${n}</span>`).join('')}${o.numbers.length > 30 ? `<span>+${o.numbers.length - 30} more</span>` : ''}</div></div>`).join('');
const marksSection = () => `<div class="card in" style="margin:18px 0 0"><h3>Numbers sold in person</h3>
  <p class="mut">Tap a number to mark it as taken. Tap again to free it. These numbers are in the draw. Crossed-out numbers were taken in the app.</p>
  <div class="row" style="margin-top:10px"><input id="markText" placeholder="1-50, 77, 120" aria-label="Numbers to mark" style="margin:0"><button type="button" class="btn" data-act="aMarkAdd">Mark</button></div>
  <div id="marks"></div>
  <label style="margin-top:4px">Buyer name for the new numbers (optional)<input name="m_name" maxlength="100"></label>
  <label>Buyer phone (optional)<input name="m_phone" inputmode="tel" placeholder="09..."></label>
  ${A.marks.buyers.length ? `<details style="margin-top:14px"><summary>Saved in-person buyers (${A.marks.buyers.length})</summary>${buyersHtml()}</details>` : ''}</div>`;

async function carForm(r) {
  await loadMarks(r?.id);
  A.car = r;
  const v = r || { title: '', car_name: '', color: '', description: '', price: '', total_tickets: '', ends_at: Date.now() + 7 * 864e5, featured: !A.raffles.length, active: true, stars: 5, images: [] };
  openSheet(r ? 'Edit car' : 'Add a car', `<form id="carForm" data-form="car">
    <label style="margin-top:0">Raffle title<input name="title" required maxlength="100" value="${esc(v.title)}" placeholder="18th Car Ekub"></label>
    <label>Car name<input name="car_name" required maxlength="100" value="${esc(v.car_name)}" placeholder="SEALION 06"></label>
    <label>Color<input name="color" maxlength="60" value="${esc(v.color)}"></label>
    <div class="two" style="margin:0"><label>Ticket price (Birr)<input name="price" type="number" min="1" required value="${v.price}"></label>
    <label>Total tickets<input id="carTotal" name="total_tickets" type="number" min="1" max="100000" required value="${v.total_tickets}"></label></div>
    <label>Ends on (your local time)<input name="ends_at" type="datetime-local" required value="${toLocal(v.ends_at)}"></label>
    <label>Description<textarea name="description" rows="3" maxlength="2000">${esc(v.description)}</textarea></label>
    <label>Gold stars on the photo (0 hides them)<input name="stars" type="number" min="0" max="5" required value="${v.stars}"></label>
    <label class="ck"><input type="checkbox" name="featured" ${v.featured ? 'checked' : ''}>Show at the top of the home page</label>
    <label class="ck"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}>Visible to users</label>
    <label>Photos<input type="file" id="carPhotos" accept="image/*" multiple></label><div class="thumbs" id="thumbs">${thumbs(v.images)}</div>
    ${r?.winner_number != null ? '' : marksSection()}</form>`,
  `<button class="btn big" form="carForm">Save</button>`);
  A.newPhotos = [];
  drawMarks();
}
const thumbs = (ids) => ids.map((i) => `<div><img src="/img/${i}" alt=""><button type="button" data-act="aDelImg" data-id="${i}" aria-label="Delete photo">×</button></div>`).join('');
const find = (id) => A.raffles.find((r) => r.id === +id);
const post = (p, json = {}) => api(p, { method: 'POST', json });

export const adminActions = {
  load,
  error: (c) => ERR[c] || 'Something went wrong. Please try again.',
  aTab(d) { A.tab = d.t; render(); },
  async aStatus(d) { A.status = d.s; await refresh(); },
  async aReceipt(d) {
    const res = await fetch(`/api/admin/orders/${d.id}/receipt`, { headers: { 'X-Init-Data': window.Telegram.WebApp.initData } });
    if (!res.ok) throw new Error('receipt');
    receiptUrls.forEach(URL.revokeObjectURL);
    receiptUrls = [URL.createObjectURL(await res.blob())];
    openSheet(`Receipt #${d.id}`, `<img src="${receiptUrls[0]}" alt="Receipt" style="width:100%;border-radius:12px">`);
  },
  async aApprove(d) { await post(`/admin/orders/${d.id}/approve`); toast('Approved'); await refresh(); },
  aReject(d) {
    openSheet(`Reject order #${d.id}?`, `<form id="rej" data-form="reject" data-id="${d.id}"><label>Reason (the buyer sees this)<input name="reason" maxlength="300"></label></form>`,
      `<button class="btn big red" form="rej">Reject</button>`);
  },
  aCar: (d) => carForm(d.id ? find(d.id) : null),
  drawMarks,
  aMark(d) {
    const M = A.marks;
    const n = +d.n;
    const set = M.saved.has(n) ? M.remove : M.add;
    if (!set.delete(n)) set.add(n);
    drawMarks();
  },
  aMarkPage(d) { A.marks.page += +d.v; drawMarks(); },
  aMarkAdd() { const s = addTyped(); if (s) toast(`${s} already taken in the app, skipped`); },
  async aDay(d) {
    const r = find(d.id);
    await api(`/admin/raffles/${r.id}`, { method: 'PUT', json: { ...r, ends_at: new Date(+new Date(r.ends_at) + d.v * 864e5) } });
    toast('End date changed'); await refresh();
  },
  aDraw(d) { ask('Draw the winner?', `<p>One confirmed ticket for <b>${esc(find(d.id).title)}</b> is picked at random and every buyer is told. This cannot be undone.</p>`, 'aDrawYes', d.id, 'Draw now', ''); },
  async aDrawYes(d) {
    const w = await post(`/admin/raffles/${d.id}/draw`);
    await refresh();
    openSheet('🏆 Winner', `<div class="empty"><h1 class="gold">#${w.number}</h1><h3>${esc(w.full_name || 'Sold in person, no name saved')}</h3><p>${esc(w.phone)}</p></div>`);
  },
  aDelete(d) { ask('Delete this car?', `<p><b>${esc(find(d.id).title)}</b> and its photos will be removed. This cannot be undone.</p>`, 'aDeleteYes', d.id, 'Delete', 'red'); },
  async aDeleteYes(d) { closeSheet(); await api(`/admin/raffles/${d.id}`, { method: 'DELETE' }); await refresh(); },
  async aDelImg(d, b) { await api(`/admin/images/${d.id}`, { method: 'DELETE' }); b.parentElement.remove(); await refresh(); },
  aDelAcc(d) { ask('Delete this account?', '<p>Buyers will no longer see it.</p>', 'aDelAccYes', d.id, 'Delete', 'red'); },
  async aDelAccYes(d) { await api(`/admin/accounts/${d.id}`, { method: 'DELETE' }); closeSheet(); await refresh(); },
  async aSendAll() { const r = await post('/admin/broadcast', { text: A.msg }); closeSheet(); toast(`Sending to ${r.count} users`); await refresh(); },
  async addPhotos(input) {
    for (const f of input.files) {
      const blob = await shrink(f);
      A.newPhotos.push(blob);
      $('#thumbs').insertAdjacentHTML('beforeend', `<div><img src="${URL.createObjectURL(blob)}" alt=""></div>`);
    }
    input.value = '';
  },
  forms: {
    async car(f) {
      const M = A.marks;
      const hasMarks = !!$('#marks');
      // Check the numbers first, so a typing mistake never leaves the car half saved.
      if (hasMarks) {
        addTyped();
        if ([...M.add].some((n) => n > formTotal())) throw Object.assign(new Error(), { code: 'bad_numbers' });
        const digits = f.elements.m_phone.value.replace(/\D/g, '');
        if (M.add.size && f.elements.m_phone.value.trim() && (digits.length < 9 || digits.length > 15)) throw Object.assign(new Error(), { code: 'bad_phone' });
      }
      const g = (k) => f.elements[k].value;
      const json = { title: g('title'), car_name: g('car_name'), color: g('color'), description: g('description'), price: +g('price'), total_tickets: +g('total_tickets'),
        stars: +g('stars'), featured: f.elements.featured.checked, active: f.elements.active.checked, ends_at: new Date(g('ends_at')) };
      // Keep the exact stored time when the date was not touched (the input has no seconds).
      if (A.car && g('ends_at') === toLocal(A.car.ends_at)) json.ends_at = A.car.ends_at;
      // Free numbers before the car is saved, so the total can be lowered in the same step.
      if (A.car && M.remove.size) {
        await post(`/admin/raffles/${A.car.id}/numbers`, { remove: [...M.remove] });
        M.remove.forEach((n) => M.saved.delete(n));
        M.remove.clear();
      }
      const { id } = await api(A.car ? `/admin/raffles/${A.car.id}` : '/admin/raffles', { method: A.car ? 'PUT' : 'POST', json });
      // If a photo upload fails, pressing Save again continues instead of adding the car twice.
      A.car = { ...json, id };
      if (M.add.size) {
        try {
          await post(`/admin/raffles/${id}/numbers`, { add: [...M.add], full_name: f.elements.m_name.value, phone: f.elements.m_phone.value });
        } catch (e) {
          if (e.code === 'numbers_taken') {
            const keep = [...M.add];
            await loadMarks(id);
            keep.forEach((n) => { if (!A.marks.app.has(n) && !A.marks.saved.has(n)) A.marks.add.add(n); });
            drawMarks();
          }
          throw e;
        }
        M.add.forEach((n) => M.saved.add(n));
        M.add.clear();
      }
      while (A.newPhotos.length) { await api(`/admin/raffles/${id}/images`, { method: 'POST', blob: A.newPhotos[0] }); A.newPhotos.shift(); }
      closeSheet(); toast('Saved'); await refresh();
    },
    async reject(f) { await post(`/admin/orders/${f.dataset.id}/reject`, { reason: f.reason.value }); closeSheet(); toast('Rejected'); await refresh(); },
    async account(f) { await post('/admin/accounts', { bank: f.bank.value, holder: f.holder.value, number: f.number.value }); toast('Added'); await refresh(); },
    async settings(f) { await api('/admin/settings', { method: 'PUT', json: { brand: f.brand.value, support: f.support.value, footer: f.footer.value } }); toast('Saved'); await refresh(); },
    broadcast(f) {
      A.msg = f.text.value.trim();
      if (!A.msg) throw Object.assign(new Error(), { code: 'bad_text' });
      ask('Send to all users?', `<div class="card in msg">${esc(A.msg)}</div>`, 'aSendAll', '', 'Send', '');
    },
  },
};
