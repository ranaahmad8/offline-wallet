// ---------- KEYS, SIGNING, NONCE ----------
const KEY_PRIV = 'wallet_priv_jwk';
const KEY_PUB = 'wallet_pub_jwk';
const KEY_NONCE = 'wallet_nonce';
const KEY_CONTACTS = 'wallet_contacts';
const KEY_SEEN = 'wallet_seen_nonces';

const EC_PARAMS = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_PARAMS = { name: 'ECDSA', hash: 'SHA-256' };
const enc = s => new TextEncoder().encode(s);

function toB64u(buf) {
  let s = '';
  new Uint8Array(buf).forEach(b => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashHex(text) {
  const buf = await crypto.subtle.digest('SHA-256', enc(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// 8-character ID derived from the public key
async function idFromPub(x, y) {
  return (await hashHex(x + y)).slice(0, 8).toUpperCase();
}

// Create the keypair once (do this the first time, while online)
async function initKeys() {
  if (localStorage.getItem(KEY_PRIV)) return getMyId();
  const kp = await crypto.subtle.generateKey(EC_PARAMS, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
  localStorage.setItem(KEY_PRIV, JSON.stringify(priv));
  localStorage.setItem(KEY_PUB, JSON.stringify(pub));
  return getMyId();
}

async function getMyId() {
  const pub = JSON.parse(localStorage.getItem(KEY_PUB));
  return idFromPub(pub.x, pub.y);
}

// "My card" = ID.x.y, which another user imports to verify my signatures
async function getMyCard() {
  const pub = JSON.parse(localStorage.getItem(KEY_PUB));
  return `${await getMyId()}.${pub.x}.${pub.y}`;
}

async function addContactFromCard(card) {
  const [id, x, y] = card.trim().split('.');
  if (!id || !x || !y) throw new Error('Bad contact card');
  if ((await idFromPub(x, y)) !== id) throw new Error('Card ID does not match key');
  const all = JSON.parse(localStorage.getItem(KEY_CONTACTS) || '{}');
  all[id] = { kty: 'EC', crv: 'P-256', x, y, ext: true };
  localStorage.setItem(KEY_CONTACTS, JSON.stringify(all));
  return id;
}

function getContact(id) {
  return JSON.parse(localStorage.getItem(KEY_CONTACTS) || '{}')[id] || null;
}

function nextNonce() {
  const n = (parseInt(localStorage.getItem(KEY_NONCE), 10) || 0) + 1;
  localStorage.setItem(KEY_NONCE, String(n));
  return n;
}

// The exact text that gets signed. sms.js must build packets from the same fields.
function txMessage({ from, to, amt, nonce, src }) {
  return `PAY|FROM:${from}|TO:${to}|AMT:${amt}|N:${nonce}|SRC:${src}`;
}

// src: 'M' = main balance, 'V' = vault
async function signTx({ to, amt, src = 'M' }) {
  const privJwk = JSON.parse(localStorage.getItem(KEY_PRIV));
  const priv = await crypto.subtle.importKey('jwk', privJwk, EC_PARAMS, false, ['sign']);
  const from = await getMyId();
  const nonce = nextNonce();
  const msg = txMessage({ from, to, amt, nonce, src });
  const sig = toB64u(await crypto.subtle.sign(SIGN_PARAMS, priv, enc(msg)));
  return { from, to, amt, nonce, src, sig };
}

async function verifyTx(tx) {
  const contact = getContact(tx.from);
  if (!contact) return { ok: false, reason: 'Unknown sender' };
  const pub = await crypto.subtle.importKey('jwk', contact, EC_PARAMS, false, ['verify']);
  const ok = await crypto.subtle.verify(SIGN_PARAMS, pub, fromB64u(tx.sig), enc(txMessage(tx)));
  return ok ? { ok: true } : { ok: false, reason: 'Bad signature' };
}

// Replay protection: each sender's nonce must keep increasing
function isReplay(from, nonce) {
  const seen = JSON.parse(localStorage.getItem(KEY_SEEN) || '{}');
  return nonce <= (seen[from] || 0);
}

function recordNonce(from, nonce) {
  const seen = JSON.parse(localStorage.getItem(KEY_SEEN) || '{}');
  seen[from] = nonce;
  localStorage.setItem(KEY_SEEN, JSON.stringify(seen));
}