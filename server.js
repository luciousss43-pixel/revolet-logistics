/**
 * Revolet Logistics — standalone deployable app
 * USA-based, HQ: 1420 Commerce Street, Dallas, TX 75202
 * Delivering globally to 120+ countries.
 * Stack: Node + Express + SQLite (node:sqlite, built into Node 22+).
 * No payment processor is connected: checkout records the order and the
 * payment on the customer's account; no card is charged.
 * First account created is automatically the admin account.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
// On Vercel the filesystem is ephemeral: use /tmp so the app can start.
// Bookings/users will NOT persist across restarts on Vercel.
const DB_PATH = process.env.DATABASE_PATH || (process.env.VERCEL ? '/tmp/revolet.db' : path.join(__dirname, 'data', 'revolet.db'));
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, is_admin INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, label TEXT,
  name TEXT, street TEXT, city TEXT, state TEXT, zip TEXT, country TEXT, phone TEXT
);
CREATE TABLE IF NOT EXISTS user_settings (
  user_id INTEGER PRIMARY KEY, currency TEXT DEFAULT 'USD', notifications INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, tracking TEXT UNIQUE NOT NULL,
  sender_name TEXT, sender_city TEXT, sender_country TEXT,
  receiver_name TEXT, receiver_city TEXT, receiver_country TEXT,
  weight_lb REAL, length_in REAL, width_in REAL, height_in REAL,
  package_type TEXT, speed TEXT, zone TEXT, currency TEXT DEFAULT 'USD',
  base_fee REAL, distance_fee REAL, fuel_fee REAL, insurance_fee REAL,
  packaging_fee REAL, express_fee REAL, subtotal REAL, tax REAL, total REAL,
  status TEXT DEFAULT 'Booked', created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shipment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tracking TEXT NOT NULL,
  status TEXT NOT NULL, note TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, order_no TEXT UNIQUE NOT NULL,
  items TEXT NOT NULL, subtotal REAL, tax REAL, total REAL, currency TEXT DEFAULT 'USD',
  payment_status TEXT DEFAULT 'Recorded — no card charged', status TEXT DEFAULT 'Processing',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS site_settings (
  id INTEGER PRIMARY KEY, whatsapp TEXT, support_email TEXT
);
INSERT OR IGNORE INTO site_settings (id, whatsapp, support_email)
  VALUES (1, '+1 (229) 508-7952', 'support@revoletlogistics.sbs');
`);

// ---------------------------------------------------------------- pricing
// Every fee line is $60 or above. Cheapest possible quote:
// base 67.50 + distance 60 + fuel 60 + insurance 60 + packaging 60 +
// express 60 = 367.50 subtotal; tax = max(60, 8.25% of subtotal) = 60;
// TOTAL = $427.50.
const RATES = { USD: 1, CAD: 1.36, EUR: 0.92, GBP: 0.79 };
const SYMBOLS = { USD: '$', CAD: 'CA$', EUR: '€', GBP: '£' };
const BASE_BY_ZONE = { local: 67.5, national: 85, international: 120 };
const EXPRESS_BY_SPEED = { standard: 60, express: 85, overnight: 110, 'same-day': 140 };
const PACKAGING_BY_TYPE = { envelope: 60, box: 75, tube: 65, fragile: 95, crate: 120, pallet: 150 };

function zoneFor(fromCity, fromCountry, toCity, toCountry) {
  const us = c => /united states|usa|\bus\b/i.test(c || '');
  const sameCity = (fromCity || '').trim().toLowerCase() === (toCity || '').trim().toLowerCase()
    && (fromCountry || '').trim().toLowerCase() === (toCountry || '').trim().toLowerCase();
  if (sameCity) return 'local';
  if (us(fromCountry) && us(toCountry)) return 'national';
  return 'international';
}
function quote(input) {
  const weight = Math.max(0.1, Number(input.weightLb) || 1);
  const l = Number(input.lengthIn) || 12, w = Number(input.widthIn) || 8, h = Number(input.heightIn) || 6;
  const volumetric = (l * w * h) / 166;
  const billable = Math.max(weight, volumetric);
  const zone = input.zone || zoneFor(input.fromCity, input.fromCountry, input.toCity, input.toCountry);
  const speed = EXPRESS_BY_SPEED[input.speed] ? input.speed : 'standard';
  const pkg = PACKAGING_BY_TYPE[input.packageType] ? input.packageType : 'box';
  const baseFee = Math.max(60, BASE_BY_ZONE[zone] + Math.max(0, billable - 1) * 4);
  const distanceFee = Math.max(60, 60 + Math.max(0, billable - 1) * 2 + (zone === 'international' ? 25 : zone === 'national' ? 10 : 0));
  const fuelFee = Math.max(60, 0.12 * (baseFee + distanceFee));
  const insuranceFee = input.insurance === 'enhanced' ? 90 : 60;
  const packagingFee = PACKAGING_BY_TYPE[pkg];
  const expressFee = EXPRESS_BY_SPEED[speed];
  const subtotal = baseFee + distanceFee + fuelFee + insuranceFee + packagingFee + expressFee;
  const tax = Math.max(60, subtotal * 0.0825);
  const total = subtotal + tax;
  const currency = RATES[input.currency] ? input.currency : 'USD';
  const rate = RATES[currency];
  const conv = v => +(v * rate).toFixed(2);
  return {
    zone, speed, packageType: pkg, weightLb: weight, volumetricWeight: +volumetric.toFixed(2),
    billableWeight: +billable.toFixed(2), currency, symbol: SYMBOLS[currency],
    baseFee: conv(baseFee), distanceFee: conv(distanceFee), fuelFee: conv(fuelFee),
    insuranceFee: conv(insuranceFee), packagingFee: conv(packagingFee),
    expressFee: conv(expressFee), subtotal: conv(subtotal), tax: conv(tax), total: conv(total),
    // USD values, for storage
    usd: { baseFee: +baseFee.toFixed(2), distanceFee: +distanceFee.toFixed(2), fuelFee: +fuelFee.toFixed(2), insuranceFee: +insuranceFee.toFixed(2), packagingFee: +packagingFee.toFixed(2), expressFee: +expressFee.toFixed(2), subtotal: +subtotal.toFixed(2), tax: +tax.toFixed(2), total: +total.toFixed(2) },
  };
}
function trackingNo() {
  return 'RVL' + String(Math.floor(100000000 + Math.random() * 900000000));
}
function orderNo() {
  return 'RVL-ORD-' + String(Math.floor(100000 + Math.random() * 900000));
}

// ---------------------------------------------------------------- shop
// 15 packaging items, all $51.99–$119.99. Photos are SVG illustrations in
// public/assets/shop/<id>.svg — replace those files with real product
// photos (same filenames) to use real photos.
const SHOP = [
  { id: 'box-small', name: 'Small Shipping Box (12×9×6 in)', price: 51.99, desc: 'Sturdy double-wall corrugated box, pack of 10.' },
  { id: 'box-medium', name: 'Medium Shipping Box (16×12×10 in)', price: 59.99, desc: 'Everyday shipping box, pack of 10.' },
  { id: 'box-large', name: 'Large Shipping Box (20×16×14 in)', price: 69.99, desc: 'Large double-wall box, pack of 8.' },
  { id: 'box-xl', name: 'Extra-Large Moving Box (24×18×18 in)', price: 79.99, desc: 'Heavy-duty moving box, pack of 6.' },
  { id: 'wardrobe-box', name: 'Wardrobe Moving Box with Bar', price: 89.99, desc: 'Hang clothes straight in — no folding, pack of 4.' },
  { id: 'mailer-padded', name: 'Padded Bubble Mailers (Pack of 25)', price: 54.99, desc: 'Self-seal padded mailers, assorted sizes.' },
  { id: 'mailer-poly', name: 'Poly Mailing Bags (Pack of 50)', price: 51.99, desc: 'Lightweight tear-proof poly mailers.' },
  { id: 'envelope-doc', name: 'Document Envelopes (Pack of 50)', price: 52.99, desc: 'Rigid document mailers, A4 / letter size.' },
  { id: 'tube-mailing', name: 'Mailing Tubes (Pack of 12)', price: 64.99, desc: 'Kraft mailing tubes for posters and plans.' },
  { id: 'bubble-wrap', name: 'Bubble Wrap Roll (175 ft)', price: 59.99, desc: 'Large-bubble protective wrap roll.' },
  { id: 'foam-sheets', name: 'Foam Packing Sheets (Pack of 50)', price: 56.99, desc: 'Cushioning foam sheets for fragile items.' },
  { id: 'packing-paper', name: 'Packing Paper Bundle (10 lb)', price: 53.99, desc: 'Clean newsprint packing paper, ink-free.' },
  { id: 'tape-heavy', name: 'Heavy-Duty Packing Tape (6 Rolls)', price: 54.99, desc: '2-inch clear packing tape, 110 yd rolls.' },
  { id: 'labels-thermal', name: 'Thermal Shipping Labels (500)', price: 62.99, desc: '4×6 direct-thermal labels, smudge-proof.' },
  { id: 'scale-digital', name: 'Digital Shipping Scale (400 lb)', price: 119.99, desc: 'Digital parcel scale with hold and tare.' },
];

// ---------------------------------------------------------------- app
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'revolet-change-me-in-production',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 7 },
}));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1d' }));

const requireAuth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: 'Please log in first.' });
const requireAdmin = (req, res, next) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Please log in first.' });
  const u = db.prepare('SELECT is_admin FROM users WHERE id=?').get(req.session.userId);
  if (!u || !u.is_admin) return res.status(403).json({ error: 'Admin only.' });
  next();
};
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, isAdmin: !!u.is_admin });

app.get('/api/config', (req, res) => {
  const s = db.prepare('SELECT * FROM site_settings WHERE id=1').get();
  res.json({
    supportEmail: s.support_email, whatsapp: s.whatsapp, whatsappUrl: 'https://wa.me/12295087952',
    address: '1420 Commerce Street, Dallas, TX 75202',
    // Smartsupp key comes ONLY from the environment — never hardcoded.
    smartsuppKey: process.env.SMARTSUPP_KEY || '',
  });
});
app.get('/api/products', (req, res) => res.json(SHOP.map(p => ({ ...p, image: `/assets/shop/${p.id}.svg` }))));
app.post('/api/quote', (req, res) => res.json(quote(req.body || {})));

app.post('/api/auth/signup', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!email || !password || password.length < 6) return res.status(400).json({ error: 'Email and a password of at least 6 characters are required.' });
  const existing = db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase());
  if (existing) return res.status(400).json({ error: 'An account with that email already exists. Please log in.' });
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (name, email, password_hash, is_admin) VALUES (?,?,?,?)')
    .run(name || email.split('@')[0], email.toLowerCase(), hash, count === 0 ? 1 : 0);
  db.prepare('INSERT OR IGNORE INTO user_settings (user_id) VALUES (?)').run(info.lastInsertRowid);
  req.session.userId = info.lastInsertRowid;
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)), firstAdmin: count === 0 });
});
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email=?').get((email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'Wrong email or password.' });
  req.session.userId = u.id;
  res.json({ user: publicUser(u) });
});
app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/auth/me', (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.session.userId);
  res.json({ user: u ? publicUser(u) : null });
});

app.post('/api/bookings', requireAuth, (req, res) => {
  const b = req.body || {};
  const q = quote(b);
  const tracking = trackingNo();
  const usd = q.usd;
  const info = db.prepare(`INSERT INTO bookings (user_id, tracking, sender_name, sender_city, sender_country,
    receiver_name, receiver_city, receiver_country, weight_lb, length_in, width_in, height_in,
    package_type, speed, zone, currency, base_fee, distance_fee, fuel_fee, insurance_fee,
    packaging_fee, express_fee, subtotal, tax, total)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    req.session.userId, tracking, b.senderName || '', b.fromCity || '', b.fromCountry || '',
    b.receiverName || '', b.toCity || '', b.toCountry || '', q.weightLb, b.lengthIn || 12, b.widthIn || 8, b.heightIn || 6,
    q.packageType, q.speed, q.zone, q.currency, usd.baseFee, usd.distanceFee, usd.fuelFee, usd.insuranceFee,
    usd.packagingFee, usd.expressFee, usd.subtotal, usd.tax, usd.total);
  db.prepare('INSERT INTO shipment_events (tracking, status, note) VALUES (?,?,?)')
    .run(tracking, 'Booked', `Booking created — ${b.fromCity || ''} to ${b.toCity || ''}.`);
  res.json({ booking: db.prepare('SELECT * FROM bookings WHERE id=?').get(info.lastInsertRowid), quote: q });
});
app.get('/api/bookings', requireAuth, (req, res) => {
  res.json(db.prepare('SELECT * FROM bookings WHERE user_id=? ORDER BY id DESC').all(req.session.userId));
});
app.get('/api/track/:tracking', (req, res) => {
  const t = (req.params.tracking || '').toUpperCase();
  const booking = db.prepare('SELECT * FROM bookings WHERE tracking=?').get(t);
  if (!booking) return res.status(404).json({ error: 'No shipment found with that tracking number. Check the number and try again.' });
  const events = db.prepare('SELECT * FROM shipment_events WHERE tracking=? ORDER BY id ASC').all(t);
  res.json({ booking, events });
});
app.get('/api/orders', requireAuth, (req, res) => {
  res.json(db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(req.session.userId));
});
app.post('/api/orders', requireAuth, (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ error: 'Your cart is empty.' });
  let subtotal = 0; const lines = [];
  for (const it of items) {
    const p = SHOP.find(x => x.id === it.id); if (!p) continue;
    const qty = Math.max(1, Number(it.qty) || 1);
    subtotal += p.price * qty; lines.push({ id: p.id, name: p.name, price: p.price, qty });
  }
  if (!lines.length) return res.status(400).json({ error: 'No valid items in cart.' });
  const tax = +(subtotal * 0.0825).toFixed(2);
  const total = +(subtotal + tax).toFixed(2);
  const no = orderNo();
  const info = db.prepare('INSERT INTO orders (user_id, order_no, items, subtotal, tax, total, currency) VALUES (?,?,?,?,?,?,?)')
    .run(req.session.userId, no, JSON.stringify(lines), subtotal, tax, total, 'USD');
  // Checkout records the payment on the customer's account. No card is
  // charged — no payment processor is connected yet.
  res.json({ order: db.prepare('SELECT * FROM orders WHERE id=?').get(info.lastInsertRowid) });
});
app.get('/api/addresses', requireAuth, (req, res) => res.json(db.prepare('SELECT * FROM addresses WHERE user_id=?').all(req.session.userId)));
app.post('/api/addresses', requireAuth, (req, res) => {
  const a = req.body || {};
  const info = db.prepare('INSERT INTO addresses (user_id, label, name, street, city, state, zip, country, phone) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.session.userId, a.label || 'Home', a.name || '', a.street || '', a.city || '', a.state || '', a.zip || '', a.country || '', a.phone || '');
  res.json(db.prepare('SELECT * FROM addresses WHERE id=?').get(info.lastInsertRowid));
});
app.get('/api/settings', requireAuth, (req, res) => res.json(db.prepare('SELECT * FROM user_settings WHERE user_id=?').get(req.session.userId) || { currency: 'USD' }));
app.post('/api/settings', requireAuth, (req, res) => {
  const cur = RATES[req.body.currency] ? req.body.currency : 'USD';
  db.prepare('INSERT INTO user_settings (user_id, currency) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET currency=excluded.currency')
    .run(req.session.userId, cur);
  res.json({ currency: cur });
});

// Admin
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const revenue = db.prepare('SELECT COALESCE(SUM(total),0) t FROM bookings').get().t
    + db.prepare('SELECT COALESCE(SUM(total),0) t FROM orders').get().t;
  res.json({
    users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
    bookings: db.prepare('SELECT COUNT(*) c FROM bookings').get().c,
    orders: db.prepare('SELECT COUNT(*) c FROM orders').get().c,
    revenue: +revenue.toFixed(2),
  });
});
app.get('/api/admin/bookings', requireAdmin, (req, res) => res.json(db.prepare('SELECT * FROM bookings ORDER BY id DESC').all()));
app.get('/api/admin/orders', requireAdmin, (req, res) => res.json(db.prepare('SELECT * FROM orders ORDER BY id DESC').all()));
app.post('/api/admin/bookings/:tracking/status', requireAdmin, (req, res) => {
  const { status, note } = req.body || {};
  const allowed = ['Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  db.prepare('UPDATE bookings SET status=? WHERE tracking=?').run(status, req.params.tracking);
  db.prepare('INSERT INTO shipment_events (tracking, status, note) VALUES (?,?,?)')
    .run(req.params.tracking, status, note || '');
  res.json({ ok: true });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

module.exports = app;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Revolet Logistics live at http://localhost:${PORT} — DB: ${DB_PATH}`));
}
