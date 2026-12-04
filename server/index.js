const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { webcrypto, createHash } = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const FILE = path.join(__dirname, 'ledger.json');
const db = fs.existsSync(FILE)
  ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
  : { users: {}, done: {}, lastNonce: {}, daily: {}, settled: {} };
const save = () => fs.writeFileSync(FILE, JSON.stringify(db, null, 2));

function cardId(card) {
  const [id, x, y] = String(card).split('.');
  if (!id || !x || !y) return null;
  const h = createHash('sha256').update(x + y).digest('hex').slice(0, 8).toUpperCase();
  return h === id ? id : null;
}

function parsePacket(str) {
  const m = String(str).match(/^PAY\|FROM:([A-F0-9]{8})\|TO:([A-F0-9]{8})\|AMT:(\d+)\|N:(\d+)\|SRC:([MV])\|SIG:([\w-]+)$/);
  if (!m) return null;
  return { from: m[1], to: m[2], amt: Number(m[3]), nonce: Number(m[4]), src: m[5], sig: m[6] };
}

async function verify(tx, card) {
  const [, x, y] = card.split('.');
  const key = await webcrypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const msg = `PAY|FROM:${tx.from}|TO:${tx.to}|AMT:${tx.amt}|N:${tx.nonce}|SRC:${tx.src}`;
  return webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key,
    Buffer.from(tx.sig, 'base64url'), Buffer.from(msg));
}

async function settle(me, packet, ts) {
  const tx = parsePacket(packet);
  if (!tx) return { status: 'REJECTED', reason: 'Bad packet' };
  const id = `${tx.from}-${tx.nonce}`;
  const out = (status, reason) => ({ id, status, reason });
  if (tx.from !== me) return out('REJECTED', 'Not your payment');
  if (tx.to === me || tx.amt <= 0) return out('REJECTED', 'Invalid payment');
  if (!db.users[tx.to]) return out('RETRY', 'Receiver not registered');
  if (!await verify(tx, db.users[me].card)) return out('REJECTED', 'Bad signature');

  // No await below, so the same payment can't be applied twice
  if (db.done[id]) return db.done[id] === packet ? out('SYNCED') : out('REJECTED', 'ID already used');
  if (tx.nonce <= (db.lastNonce[me] || 0)) return out('REJECTED', 'Old nonce');
  if (tx.src === 'V') {
    const day = `${me}-${new Date(ts).toLocaleDateString('en-CA')}`;
    if (tx.amt > 500 || (db.daily[day] || 0) + tx.amt > 1500) return out('REJECTED', 'Vault limit');
    db.daily[day] = (db.daily[day] || 0) + tx.amt;
  } else {
    if (db.users[me].balance < tx.amt) return out('REJECTED', 'Insufficient funds');
    db.users[me].balance -= tx.amt;
  }
  db.users[tx.to].balance += tx.amt;
  db.lastNonce[me] = tx.nonce;
  db.done[id] = packet;
  (db.settled[tx.to] ||= []).push(id);
  save();
  return out('SYNCED');
}

app.post('/sync', async (req, res) => {
  try {
    const { card, balance, txs = [] } = req.body;
    const me = cardId(card);
    if (!me) return res.status(400).json({ error: 'Bad card' });
    if (!db.users[me]) {
      if (!Number.isFinite(balance) || balance < 0) return res.status(400).json({ error: 'Bad balance' });
      db.users[me] = { card, balance };
      save();
    }
    const nonceOf = t => parsePacket(t.packet)?.nonce || 0;
    const results = [];
    let wait = false;
    for (const t of [...txs].sort((a, b) => nonceOf(a) - nonceOf(b))) {
      // Once one payment must wait, later ones wait too, to keep nonce order
      const r = wait
        ? { id: `${me}-${nonceOf(t)}`, status: 'RETRY' }
        : await settle(me, t.packet, t.ts);
      if (r.status === 'RETRY') wait = true;
      results.push(r);
    }
    res.json({ results, settled: db.settled[me] || [], balance: db.users[me].balance });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.listen(3000, () => console.log('Sync server on http://localhost:3000'));