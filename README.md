# Revolet Logistics — standalone live version

A standalone, deployable copy of the Revolet Logistics website/app, built to run
**outside Muse** on the owner's own domain **revoletlogistics.sbs**.

- **Company:** Revolet Logistics — USA-based, HQ 1420 Commerce Street, Dallas, TX 75202, delivering globally to 120+ countries.
- **Theme:** burgundy and black only. No gold, no other colours.
- **Support email:** support@revoletlogistics.sbs (everywhere on the site)
- **WhatsApp support:** +1 (229) 508-7952 — https://wa.me/12295087952
- **Live chat:** Smartsupp, loaded only when `SMARTSUPP_KEY` is set (see below).

Nothing in this folder was bought, deployed, or pointed at a host yet — it is
code, ready to deploy. See "Deploy it" below.

## What works

- **Sign up / log in / log out** — accounts are saved in SQLite (`data/revolet.db`). The **first account created is automatically the admin account**.
- **Delivery cost calculator** — pickup/delivery city and country, weight in lb, size in inches, package type, speed, currency (USD / CAD / EUR / GBP). Shows volumetric weight (L×W×H ÷ 166), billable weight, and a breakdown: base fee, distance fee, fuel surcharge (12%, $60 minimum), insurance, packaging, express fee, subtotal, sales tax (8.25%, $60 minimum), TOTAL. **Every fee line is $60 or above; the cheapest possible quote is $427.50.**
- **Track a shipment** — enter a tracking number (starts `RVL…`) and see the timeline, which updates when the admin changes the status.
- **5-step booking** — sender → receiver → package → speed & insurance → review & confirm. Saves the booking and generates a real tracking number.
- **Packaging shop** — 15 items, all with photos (SVG illustrations in `public/assets/shop/` — replace those files with real product photos using the same filenames), all **$51.99–$119.99**, cart and checkout that saves orders. **Checkout records the payment on the customer's account; no card is charged — no payment processor is connected yet.**
- **User dashboard** — your shipments, shop orders, and settings.
- **Admin dashboard** — users, bookings, orders, recorded revenue, and update any booking's tracking status (Booked → Picked up → In transit → Out for delivery → Delivered).
- **Pages** — Home (hero video + people/founders by role only, no invented founder names), Services, Pricing, Coverage, FAQ, Help Center, Contact, Terms & Privacy.
- **Logo** — the transparent burgundy/black hexagon-R monogram in `public/assets/logo.png`, used in the header and footer.

## Run it locally

```bash
cd revolet-logistics-live
npm install
cp .env.example .env        # optional; edit SESSION_SECRET inside
npm start                   # → http://localhost:3000
```

Then: sign up (that first account is admin), try the calculator, book a
shipment, track it, add a shop item to the cart and check out.

## Deploy it on Vercel — free Hobby, no card needed

Vercel is now supported too (`api/index.js` + `vercel.json` are in this
folder). No card is needed for the Hobby plan.

**Warning: on Vercel the SQLite database lives in /tmp and does NOT
persist.** Sign-ups, bookings and orders work, but they reset when Vercel
restarts the serverless function. Use Vercel to get a live public link
today; use Render (below) when you want bookings to be kept long-term.

1. **Put the code on GitHub** (free account): create a new repository, upload
   this whole folder (do **not** upload `.env` or `data/` — they are ignored).
   Include the new files `api/index.js` and `vercel.json`.
2. **Create a Vercel account** at https://vercel.com (free Hobby) — sign in
   with GitHub.
3. **Add New → Project → Import** your repo. Framework preset: Other.
   Build Command: leave empty / `npm install`. Output: leave default.
4. **Environment variables** (Vercel → your project → Settings →
   Environment Variables):
   - `SESSION_SECRET` — paste a long random string.
   - `SMARTSUPP_KEY` — paste your Smartsupp key here. If you leave it empty, no live-chat script loads. Never put the key in the code.
5. **Deploy.** Vercel gives you a temporary address like
   `https://revolet-logistics.vercel.app`. Open it and test: sign up (first
   account = admin), calculator (cheapest quote $427.50), booking, tracking.
6. **Point your domain at it later:** Vercel → Settings → Domains → add
   `revoletlogistics.sbs`, copy the DNS records Vercel shows, add them in
   Spaceship → Nameservers & DNS.

## Deploy it on Render — free tier (keeps bookings)

Render is recommended because this app needs a small server and a database
file that survives restarts. Vercel's free tier is for serverless/static
sites and its filesystem is temporary, so bookings would be lost — do not
deploy this app to Vercel as-is.

1. **Put the code on GitHub** (free account): create a new repository, upload
   this whole folder (do **not** upload `.env` or `data/` — they are ignored).
2. **Create a Render account** at https://render.com (free).
3. **New → Web Service → Build and deploy from a Git repository** → pick your repo.
   Render reads `render.yaml` in this folder and sets it up: Node, `npm install`,
   `npm start`, plus a 1 GB persistent disk for the database.
4. **Environment variables** (Render → your service → Environment):
   - `NODE_ENV` = `production` (already in render.yaml)
   - `SESSION_SECRET` — Render generates one (already in render.yaml); or paste your own long random string.
   - `SMARTSUPP_KEY` — paste your Smartsupp key here. If you leave it empty, no live-chat script loads. Never put the key in the code or in a public README.
   - `DATABASE_PATH` is already set to the persistent disk in render.yaml.
5. **Deploy.** Render gives you a temporary address like `https://revolet-logistics.onrender.com`. Open it and test: sign up (first account = admin), calculator, booking, tracking.
6. **Point your domain at it** (see below).

## Point revoletlogistics.sbs at it (Spaceship DNS)

Your domain **revoletlogistics.sbs** is already bought on Spaceship and renews
Dec 3, 2027 (auto-renew on). In Spaceship, open the domain → **Nameservers & DNS**:

1. In Render, open your service → **Settings → Custom Domains** → add
   `revoletlogistics.sbs` (and `www.revoletlogistics.sbs` if you want it).
   Render shows you the exact DNS records it needs — usually a `CNAME` for
   `www` pointing at your Render address, and an `A` record for `@` (the root)
   pointing at the IP Render shows.
2. In Spaceship DNS, add exactly those records Render gave you. Delete any
   conflicting old `A` / `CNAME` records for the same names.
3. Wait for DNS to spread (usually minutes, sometimes up to a few hours), then
   open https://revoletlogistics.sbs. Render issues the free HTTPS certificate
   automatically once DNS points at it.

## Email for the domain (already started)

- In Spaceship, the domain is connected to **Spacemail Pro (trial)**.
- Create the mailbox **support** (so the address is support@revoletlogistics.sbs)
  in Spaceship → your domain → Spacemail → Create mailbox. The site already
  shows that address everywhere; mail to it will bounce until the mailbox exists.
- Spacemail Pro is a trial — check its price in Spaceship before the trial ends,
  or the mailbox will stop working.

## What is NOT connected yet

- **No payment processor.** Checkout records orders and payments on the
  customer's Revolet account; no card is charged. To take real card payments,
  connect Stripe (or similar) and update the checkout in `server.js` — do not
  collect card numbers in this app as it stands.
- **No real founder photos/names.** Founders are shown by role only. Swap in
  real photos/names in `public/index.html` when the owners supply them.
- **Shop photos are illustrations.** Replace the SVG files in
  `public/assets/shop/` with real product photos (same filenames).

## Files

```
server.js                  Express app + SQLite (node:sqlite) + pricing engine
public/index.html          All pages (single-page app)
public/app.js              Front-end: auth, calculator, tracking, shop, booking, admin
public/style.css           Burgundy-and-black theme
public/assets/logo.png     Transparent burgundy/black hexagon-R monogram
public/assets/hero.mp4     Homepage hero video
public/assets/shop/*.svg   15 packaging product photos (illustrations)
render.yaml                Render deploy config (web service + persistent disk)
.env.example               Environment variables to set (copy to .env)
```
