/* Revolet Logistics — front-end. All prices come from the server (/api/quote)
   so the calculator preview and booking totals always agree. */
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
let me = null, cart = [], products = [], bookStep = 1;

async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...(opts || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}
function money(n, sym) { return (sym || '$') + Number(n).toFixed(2); }
function quoteLines(q) {
  const rows = [['Base fee', q.baseFee], ['Distance fee', q.distanceFee],
    ['Fuel surcharge (12%, $60 minimum)', q.fuelFee], ['Insurance', q.insuranceFee],
    ['Packaging', q.packagingFee], ['Express fee', q.expressFee]];
  return rows.map(([l, v]) => `<div class="quote-line"><span>${l}</span><b>${money(v, q.symbol)}</b></div>`).join('') +
    `<div class="quote-line"><span>Subtotal</span><b>${money(q.subtotal, q.symbol)}</b></div>` +
    `<div class="quote-line"><span>Sales tax (8.25%, $60 minimum)</span><b>${money(q.tax, q.symbol)}</b></div>` +
    `<div class="quote-line" style="font-size:20px"><span>TOTAL</span><b>${money(q.total, q.symbol)}</b></div>` +
    `<p class="muted">Billable weight: ${q.billableWeight} lb (actual ${q.weightLb} lb, volumetric ${q.volumetricWeight} lb) · Zone: ${q.zone} · ${q.currency}</p>`;
}
function show(page) {
  $$('.page').forEach(p => p.classList.remove('active'));
  const el = $('#page-' + page) || $('#page-home');
  el.classList.add('active');
  $$('#nav a[data-page]').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  window.scrollTo(0, 0);
  if (page === 'dashboard') loadDashboard();
  if (page === 'admin') loadAdmin();
  if (page === 'shop') loadShop();
}
function route() {
  const h = location.hash.replace('#/', '') || 'home';
  show(h.split('/')[0]);
}
window.addEventListener('hashchange', route);

// Config: Smartsupp key comes from the server, which reads SMARTSUPP_KEY.
fetch('/api/config').then(r => r.json()).then(c => {
  if (c.smartsuppKey) {
    window._smartsupp = window._smartsupp || {};
    window._smartsupp.key = c.smartsuppKey;
    const s = document.createElement('script');
    s.src = 'https://www.smartsuppchat.com/loader.js'; s.async = true;
    document.head.appendChild(s);
  }
});
$('#chatBtn').onclick = () => {
  if (window.smartsupp) window.smartsupp('chat:open');
  else alert('Live chat is not set up yet. Email support@revoletlogistics.sbs or WhatsApp +1 (229) 508-7952.');
};

// Auth
async function refreshMe() {
  const j = await api('/api/auth/me'); me = j.user;
  $('#authLinks').innerHTML = me
    ? `<a href="#/dashboard">Hi, ${me.name}</a><a href="#" id="logoutLink">Log out</a>${me.isAdmin ? '<a href="#/admin">Admin</a>' : ''}`
    : '<a href="#/login">Log in</a><a href="#/signup">Sign up</a>';
  const lo = $('#logoutLink');
  if (lo) lo.onclick = async e => { e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); location.hash = '#/'; refreshMe(); };
}
$('#signupForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { const j = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    await refreshMe(); alert(j.firstAdmin ? 'Account created — you are the admin (first account).' : 'Account created. Welcome to Revolet!');
    location.hash = '#/dashboard'; } catch (err) { $('#signupErr').textContent = err.message; }
};
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
    await refreshMe(); location.hash = '#/dashboard'; } catch (err) { $('#loginErr').textContent = err.message; }
};

// Calculator
$('#calcForm').onsubmit = async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  d.weightLb = +d.weightLb; d.lengthIn = +d.lengthIn; d.widthIn = +d.widthIn; d.heightIn = +d.heightIn;
  const q = await api('/api/quote', { method: 'POST', body: JSON.stringify(d) });
  $('#calcResult').innerHTML = '<h2>Your quote</h2>' + quoteLines(q) + '<p><a class="btn" href="#/booking">Book this shipment</a></p>';
};

// Track
$('#trackForm').onsubmit = async e => {
  e.preventDefault();
  const t = new FormData(e.target).get('tracking').trim().toUpperCase();
  try {
    const j = await api('/api/track/' + encodeURIComponent(t));
    const b = j.booking;
    $('#trackResult').innerHTML = `<h2>${b.tracking} — ${b.status}</h2>
      <p>${b.sender_city}, ${b.sender_country} → ${b.receiver_city}, ${b.receiver_country} · ${b.weight_lb} lb · Total $${b.total}</p>
      <div class="timeline">${j.events.map(ev => `<div><b>${ev.status}</b> — ${ev.note || ''}<br><span class="muted">${ev.created_at}</span></div>`).join('')}</div>`;
  } catch (err) { $('#trackResult').innerHTML = `<p class="error">${err.message}</p>`; }
};

// Shop
async function loadShop() {
  if (!products.length) products = await api('/api/products');
  $('#shopGrid').innerHTML = products.map(p => `<div class="card product"><img src="${p.image}" alt="${p.name}">
    <h3>${p.name}</h3><p>${p.desc}</p><p class="price">$${p.price.toFixed(2)}</p>
    <button class="btn" onclick="addToCart('${p.id}')">Add to cart</button></div>`).join('');
  renderCart();
}
window.addToCart = id => { const it = cart.find(x => x.id === id); if (it) it.qty++; else cart.push({ id, qty: 1 }); renderCart(); };
function renderCart() {
  if (!cart.length) { $('#cartView').innerHTML = '<p class="muted">Your cart is empty.</p>'; return; }
  let sub = 0;
  $('#cartView').innerHTML = cart.map(it => { const p = products.find(x => x.id === it.id); sub += p.price * it.qty;
    return `<div class="quote-line"><span>${p.name} × ${it.qty}</span><b>$${(p.price * it.qty).toFixed(2)}</b></div>`; }).join('') +
    `<div class="quote-line"><span>Subtotal</span><b>$${sub.toFixed(2)}</b></div>`;
}
$('#checkoutBtn').onclick = async () => {
  if (!me) { alert('Please log in or sign up first.'); location.hash = '#/login'; return; }
  if (!cart.length) { alert('Your cart is empty.'); return; }
  try {
    const j = await api('/api/orders', { method: 'POST', body: JSON.stringify({ items: cart }) });
    $('#orderResult').innerHTML = `<p><b>Order ${j.order.order_no} saved — $${j.order.total}.</b> Payment recorded on your account; no card was charged.</p>`;
    cart = []; renderCart();
  } catch (err) { alert(err.message); }
};

// Booking (5 steps)
function setStep(n) {
  bookStep = n;
  $$('.book-step').forEach(s => s.hidden = +s.dataset.step !== n);
  $$('#bookSteps .step').forEach((s, i) => s.classList.toggle('on', i + 1 === n));
  $('#bookBack').hidden = n === 1; $('#bookNext').hidden = n === 5; $('#bookConfirm').hidden = n !== 5;
  if (n === 5) showReview();
}
async function showReview() {
  const d = Object.fromEntries(new FormData($('#bookForm')));
  d.weightLb = +d.weightLb; d.lengthIn = +d.lengthIn; d.widthIn = +d.widthIn; d.heightIn = +d.heightIn;
  const q = await api('/api/quote', { method: 'POST', body: JSON.stringify(d) });
  $('#bookReview').innerHTML = `<p><b>${d.senderName}</b> (${d.fromCity}, ${d.fromCountry}) → <b>${d.receiverName}</b> (${d.toCity}, ${d.toCountry})</p>
    <p>${q.weightLb} lb · ${q.packageType} · ${q.speed} · ${q.zone}</p>` + quoteLines(q);
  $('#bookForm').dataset.quote = JSON.stringify(q);
}
$('#bookNext').onclick = () => { if (bookStep < 5) setStep(bookStep + 1); };
$('#bookBack').onclick = () => { if (bookStep > 1) setStep(bookStep - 1); };
$('#bookForm').onsubmit = async e => {
  e.preventDefault();
  if (!me) { alert('Please log in or sign up first.'); location.hash = '#/login'; return; }
  const d = Object.fromEntries(new FormData(e.target));
  d.weightLb = +d.weightLb; d.lengthIn = +d.lengthIn; d.widthIn = +d.widthIn; d.heightIn = +d.heightIn;
  try {
    const j = await api('/api/bookings', { method: 'POST', body: JSON.stringify(d) });
    $('#bookResult').innerHTML = `<p><b>Booking confirmed!</b> Tracking number: <b>${j.booking.tracking}</b> — Total $${j.booking.total}.</p><p><a href="#/track">Track it</a> · <a href="#/dashboard">View in dashboard</a></p>`;
    setStep(1);
  } catch (err) { alert(err.message); }
};

// Dashboard
async function loadDashboard() {
  if (!me) { $('#dashView').innerHTML = '<p>Please <a href="#/login">log in</a> or <a href="#/signup">sign up</a> to see your dashboard.</p>'; return; }
  const [bookings, orders, settings] = await Promise.all([api('/api/bookings'), api('/api/orders'), api('/api/settings')]);
  $('#dashView').innerHTML = `<p>Welcome, <b>${me.name}</b> (${me.email})${me.isAdmin ? ' — <b>Admin</b>' : ''}</p>
  <div class="card"><h2>My shipments</h2>${bookings.length ? bookings.map(b => `<div class="quote-line"><span><b>${b.tracking}</b> — ${b.sender_city} → ${b.receiver_city} · ${b.status}</span><b>$${b.total}</b></div>`).join('') : '<p class="muted">No shipments yet. <a href="#/booking">Book one</a>.</p>'}</div>
  <div class="card"><h2>My shop orders</h2>${orders.length ? orders.map(o => `<div class="quote-line"><span><b>${o.order_no}</b> — ${o.status} · ${o.payment_status}</span><b>$${o.total}</b></div>`).join('') : '<p class="muted">No orders yet.</p>'}</div>
  <div class="card"><h2>Settings</h2><p>Preferred currency: <b>${settings.currency || 'USD'}</b> — change it at booking or in the calculator.</p><p><a href="#/booking">New booking</a> · <a href="#/shop">Packaging shop</a></p></div>`;
}

// Admin
async function loadAdmin() {
  if (!me) { $('#adminView').innerHTML = '<p>Please <a href="#/login">log in</a> as the admin.</p>'; return; }
  try {
    const [stats, bookings, orders] = await Promise.all([api('/api/admin/stats'), api('/api/admin/bookings'), api('/api/admin/orders')]);
    $('#adminView').innerHTML = `<div class="grid">
      <div class="card"><h3>Users</h3><p style="font-size:28px">${stats.users}</p></div>
      <div class="card"><h3>Bookings</h3><p style="font-size:28px">${stats.bookings}</p></div>
      <div class="card"><h3>Orders</h3><p style="font-size:28px">${stats.orders}</p></div>
      <div class="card"><h3>Revenue (recorded)</h3><p style="font-size:28px">$${stats.revenue.toFixed(2)}</p></div></div>
    <div class="card"><h2>All bookings</h2>${bookings.map(b => `<div class="quote-line"><span><b>${b.tracking}</b> — ${b.sender_city} → ${b.receiver_city} · <b>${b.status}</b></span><span><select onchange="setStatus('${b.tracking}', this.value)"><option value="">Update status…</option><option>Picked up</option><option>In transit</option><option>Out for delivery</option><option>Delivered</option></select> $${b.total}</span></div>`).join('') || '<p class="muted">No bookings yet.</p>'}</div>
    <div class="card"><h2>All shop orders</h2>${orders.map(o => `<div class="quote-line"><span><b>${o.order_no}</b> — ${o.status}</span><b>$${o.total}</b></div>`).join('') || '<p class="muted">No orders yet.</p>'}</div>`;
  } catch (err) { $('#adminView').innerHTML = `<p class="error">${err.message}</p>`; }
}
window.setStatus = async (tracking, status) => {
  if (!status) return;
  await api('/api/admin/bookings/' + tracking + '/status', { method: 'POST', body: JSON.stringify({ status, note: 'Status updated by admin.' }) });
  alert(tracking + ' is now ' + status + '.'); loadAdmin();
};

$('#contactForm').onsubmit = e => { e.preventDefault(); $('#contactDone').textContent = 'Thank you — your message is noted. For the fastest reply, WhatsApp +1 (229) 508-7952 or email support@revoletlogistics.sbs.'; e.target.reset(); };

refreshMe(); route(); setStep(1);
