# Offline Wallet
# Jugaad Pay: An Offline-First Wallet

> Internet ho ya na ho, payment chalti rahe.
> *(Payments keep working, with or without internet.)*

Jugaad Pay is an offline-first Progressive Web App (PWA) wallet built for the Jugaad 2.0 hackathon. Two phones can exchange signed payments with **no internet at all**, using QR codes or SMS. When connectivity returns, a backend server re-verifies every payment and settles it.

> **Note:** Balances are simulated. This is a prototype and does not move real money.

---

## Features

- **Works offline:** a service worker caches the app, so it opens even in Airplane Mode.
- **PIN lock:** the PIN is stored only as a salted SHA-256 hash. 5 wrong tries cause a 30-second lockout.
- **Signed payments:** each phone generates its own ECDSA P-256 key pair using the Web Crypto API. Every payment is digitally signed.
- **Replay protection:** every payment carries an increasing nonce, so the same payment cannot be used twice.
- **QR payments:** the receiver shows a request QR, the sender scans it and signs, then shows a proof QR that the receiver scans.
- **SMS payments:** the same signed payment as a packet under 160 characters, sent through an `sms:` link, with an incoming-SMS parser and an ACK reply.
- **Emergency Vault:** a separate pre-funded balance with its own PIN, a per-payment limit (Rs. 500), a daily limit (Rs. 1,500) and an SOS SMS.
- **Sync and receipts:** queued payments are uploaded to a Node.js server that re-checks everything and sends Telegram bot receipts.

---

## How it works

### 1. Identity and keys

On first launch the phone creates an ECDSA P-256 key pair. Its **Wallet ID** is the first 8 characters of a SHA-256 hash of the public key. Two users exchange **contact cards** (`ID.x.y`, shown as a QR) once, so each phone knows the other's public key. This exchange is required before offline verification, because SMS packets do not carry the public key.

### 2. Making a payment offline

```
Receiver phone                         Sender phone
--------------                         ------------
Enter amount, generate request QR  --> Scan QR
                                       Check balance, sign payment
                                       Balance goes down, receipt shown
Scan proof QR                      <-- Proof QR (signed packet)
Verify signature, nonce, recipient
Balance goes up, receipt shown
```

The signed text is:

```
PAY|FROM:<id>|TO:<id>|AMT:<n>|N:<nonce>|SRC:<M or V>
```

`SRC` is `M` for the main balance or `V` for the Vault. The SMS packet is this text plus `|SIG:<base64url signature>`, about 146 characters.

At this stage the payment is **OFFLINE_VERIFIED**. It is a verified, signed promise to pay, and both phones have updated their local balances.

### 3. Settlement at sync (when the money really moves)

When the internet returns, the app calls `POST /sync` on the backend. For each payment the server:

1. Checks that the payment was uploaded by its own sender, is not a self-payment, and that both users are registered.
2. Verifies the ECDSA signature using the registered public key.
3. Checks that the nonce is higher than the last one seen for that sender.
4. Applies limits: Vault payments are capped at Rs. 500 each and Rs. 1,500 per day. Main-balance payments need enough ledger balance.
5. Updates the ledger (sender down, receiver up) and sends Telegram receipts to both users.

Statuses shown in History: **OFFLINE_VERIFIED** (yellow), **SYNCED** (green), **REJECTED** (red). The sender syncs first, then the receiver syncs to flip its own rows to SYNCED.

---

## Tech stack

| Part | Technology |
|---|---|
| App | PWA with plain HTML, CSS and JavaScript (no frameworks, no CDN) |
| Offline | Service worker (network-first with cache fallback) |
| Crypto | Web Crypto API: ECDSA P-256, SHA-256 |
| QR | `qrcode.min.js` (generate), `html5-qrcode.min.js` (scan), both bundled locally |
| Backend | Node.js, Express, cors, dotenv |
| Receipts | Telegram Bot API |
| Storage | `localStorage` on the phone, `ledger.json` on the server |

---

## Project structure

```
offline-wallet/
├── public/                 # Frontend (deploy this)
│   ├── index.html          # Jugaad Pay UI
│   ├── dev.html            # Plain test skeleton (same element IDs)
│   ├── style.css           # Theme (colours at the top in :root)
│   ├── ui.js               # Connects the UI to the wallet logic
│   ├── app.js              # PIN lock, QR flow, history, sync client
│   ├── crypto.js           # Keys, signing, verification, nonces
│   ├── sms.js              # SMS packet build/parse, ACK, sms: links
│   ├── vault.js            # Vault PIN, limits, SOS
│   ├── sw.js               # Service worker
│   ├── manifest.json       # PWA manifest
│   ├── icon.svg
│   └── lib/                # qrcode.min.js, html5-qrcode.min.js
└── server/                 # Backend
    ├── index.js            # Express server, /sync endpoint
    ├── package.json
    ├── .env                # BOT_TOKEN (never committed)
    └── ledger.json         # Created at runtime (never committed)
```

---

## Run it locally

**Requirements:** Node.js.

### Backend

```bash
cd server
npm install
```

Create `server/.env`:

```
BOT_TOKEN=your_telegram_bot_token
```

Then start it:

```bash
node index.js
```

The server runs on port 3000.

### Frontend

From the project root, serve the `public/` folder on port 8000, for example:

```bash
npx serve public -l 8000
```

Open `http://localhost:8000/index.html`. To test two "devices" on one laptop, use `http://localhost:8000` and `http://127.0.0.1:8000`, since each has separate storage.

### Telegram receipts

1. Create a bot with **@BotFather** and put the token in `server/.env`.
2. Each user presses **Start** on the bot and gets their chat ID from **@userinfobot**.
3. Paste the chat ID in the app's Home screen and tap save.

---

## Deploy for phone use

Phone cameras and service workers need **HTTPS**.

1. Deploy `public/` to GitHub Pages or Cloudflare Pages. If Pages serves from the repo root, the URL includes `/public/`.
2. Give the backend a public HTTPS URL (for example Render, or a cloudflared tunnel).
3. Set `API_URL` in `public/app.js` to that backend URL.

**Service worker:** it is network-first, so online devices always load the newest files and offline devices fall back to the cache. A device that previously ran an older cache-first version may need a one-time reset (Site settings, then Clear & reset). Note that this clears local data.

---

## Test flow

1. Open the app on two phones while online and unlock once (this registers each user with the server).
2. Exchange contact cards (Home, then Show my card / Scan contact card).
3. Turn on Airplane Mode on both phones.
4. Receiver: Receive, enter an amount, Generate QR.
5. Sender: Pay, scan the QR, Confirm & Sign.
6. Receiver: scan the sender's proof QR. Both balances update.
7. Turn the internet back on and tap Sync Now on both phones. Rows turn SYNCED and Telegram receipts arrive.

---

## Security notes and limits (prototype)

- Balances are simulated, not real money.
- The private key is stored in `localStorage` as a JWK. Production would use non-extractable keys in secure hardware.
- PINs use a single salted SHA-256, which is fast to brute force. Production would use a slow hash such as PBKDF2 or Argon2.
- A user must register (unlock once online) **before** going offline, so the server's baseline balance is correct.
- The server does not yet track Vault balance or funding.
- A main-balance payment can be rejected at sync if the sender overspent offline. Production would limit offline spending to the pre-funded Vault and add refunds or a guarantee.
- ACKs are not signed yet.

---

## How a real wallet (JazzCash, Easypaisa) would use this

- The company's server holds the real money and is the source of truth.
- The customer pre-loads a small limited offline balance, like the Vault.
- Each payment is signed with a key in secure hardware, with a counter against replays.
- When either phone reconnects, the server verifies, settles and sends receipts.
- Production would add a licensed bank or Raast-style partner, fingerprint (WebAuthn) unlock, signed ACKs and refunds.

---

## Team

- Ahmed: wallet logic, crypto, backend
- UI design: teammate

Built for **Jugaad 2.0**.
