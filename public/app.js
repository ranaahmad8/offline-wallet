if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}

const state = { vaultMode: false };

function updatePill() {
  const pill = document.getElementById('status-pill');
  if (!pill) return;
  pill.classList.remove('online', 'offline', 'vault');
  if (!navigator.onLine && state.vaultMode) {
    pill.textContent = 'OFFLINE — Vault Mode Active';
    pill.classList.add('vault');
  } else if (!navigator.onLine) {
    pill.textContent = 'OFFLINE — Local Cryptographic & SMS Mode';
    pill.classList.add('offline');
  } else {
    pill.textContent = 'ONLINE — Synced';
    pill.classList.add('online');
  }
}
window.addEventListener('online', updatePill);
window.addEventListener('offline', updatePill);

let walletUnlocked = false;
function showScreen(id) {
  if (!walletUnlocked && id !== 'screen-lock') return;
  stopScan();
  onScreenChange(id);
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  document.getElementById(id)?.classList.remove('hidden');
}

// ---------- PIN LOCK ----------
const PIN_KEY = 'wallet_pin_hash';
const SALT_KEY = 'wallet_pin_salt';
const MAX_TRIES = 5;
const LOCKOUT_MS = 30000;

let pinEntered = '';
let pinMode = 'unlock';   // 'setup' | 'confirm' | 'unlock'
let firstPin = '';
let failedTries = 0;
let lockedUntil = 0;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

function getSalt() {
  let s = localStorage.getItem(SALT_KEY);
  if (!s) {
    s = Array.from(crypto.getRandomValues(new Uint8Array(8)))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(SALT_KEY, s);
  }
  return s;
}

const hashPin = pin => sha256(getSalt() + pin);

function setPinMessage(title, error = '') {
  const t = document.getElementById('pin-title');
  const e = document.getElementById('pin-error');
  if (t) t.textContent = title;
  if (e) e.textContent = error;
}

function renderDots() {
  const dots = document.getElementById('pin-dots');
  if (dots) dots.textContent = '●'.repeat(pinEntered.length) + '○'.repeat(4 - pinEntered.length);
}

function buildPad() {
  const pad = document.getElementById('pin-pad');
  if (!pad || pad.querySelector('.pin-key')) return; // friend's UI may already have keys
  ['1','2','3','4','5','6','7','8','9','','0'].forEach(k => {
    if (k === '') { pad.appendChild(document.createElement('span')); return; }
    const b = document.createElement('button');
    b.className = 'pin-key';
    b.dataset.key = k;
    b.textContent = k;
    pad.appendChild(b);
  });
}

function startLockScreen() {
  pinEntered = '';
  firstPin = '';
  pinMode = localStorage.getItem(PIN_KEY) ? 'unlock' : 'setup';
  setPinMessage(pinMode === 'setup' ? 'Create a 4-digit PIN' : 'Enter your PIN');
  renderDots();
  showScreen('screen-lock');
}

async function onPinComplete() {
  if (pinMode === 'setup') {
    firstPin = pinEntered;
    pinEntered = '';
    pinMode = 'confirm';
    setPinMessage('Confirm your PIN');
  } else if (pinMode === 'confirm') {
    if (pinEntered === firstPin) {
      localStorage.setItem(PIN_KEY, await hashPin(pinEntered));
      unlockWallet();
      return;
    }
    pinEntered = '';
    firstPin = '';
    pinMode = 'setup';
    setPinMessage('Create a 4-digit PIN', 'PINs did not match. Try again.');
  } else {
    if (Date.now() < lockedUntil) {
      pinEntered = '';
      setPinMessage('Enter your PIN', 'Too many attempts. Wait a bit.');
    } else if (await hashPin(pinEntered) === localStorage.getItem(PIN_KEY)) {
      failedTries = 0;
      unlockWallet();
      return;
    } else {
      failedTries++;
      pinEntered = '';
      if (failedTries >= MAX_TRIES) {
        lockedUntil = Date.now() + LOCKOUT_MS;
        failedTries = 0;
        setPinMessage('Enter your PIN', 'Locked for 30 seconds.');
      } else {
        setPinMessage('Enter your PIN', `Wrong PIN (${MAX_TRIES - failedTries} tries left)`);
      }
    }
  }
  renderDots();
}

function unlockWallet() {
  pinEntered = '';
  renderDots();
  setPinMessage('', '');
  walletUnlocked = true;
renderBalances();
renderHistory();
    showScreen('screen-home');
  syncNow();;
}

function lockWallet() {
  startLockScreen();
}

document.addEventListener('click', e => {
  const key = e.target.closest('.pin-key');
  if (key && pinEntered.length < 4) {
    pinEntered += key.dataset.key;
    renderDots();
    if (pinEntered.length === 4) onPinComplete();
  }
  if (e.target.closest('#pin-back')) {
    pinEntered = pinEntered.slice(0, -1);
    renderDots();
  }
  if (e.target.closest('#btn-biometric')) {
    setPinMessage(document.getElementById('pin-title')?.textContent || '', 'Fingerprint unlock coming soon. Use your PIN.');
  }
});

document.addEventListener('DOMContentLoaded', () => {
  updatePill();
  initKeys().catch(console.error);
  buildPad();
  startLockScreen();
});

// ---------- PHASE 4: PAYMENTS ----------
const $ = id => document.getElementById(id);
const BAL_KEY = 'wallet_balance';
const TX_KEY = 'wallet_txs';

function getBalance() {
  const v = localStorage.getItem(BAL_KEY);
  if (v === null) { localStorage.setItem(BAL_KEY, '5000'); return 5000; }
  return Number(v);
}
function setBalance(n) { localStorage.setItem(BAL_KEY, String(n)); renderBalances(); }
function getVault() { return Number(localStorage.getItem('wallet_vault_balance') || 0); }
function getTxs() { return JSON.parse(localStorage.getItem(TX_KEY) || '[]'); }
function addTx(t) {
  const all = getTxs();
  all.unshift(t);
  localStorage.setItem(TX_KEY, JSON.stringify(all));
  renderHistory();
}

function renderBalances() {
  if ($('main-balance')) $('main-balance').textContent = 'Rs. ' + getBalance();
  if ($('vault-balance')) $('vault-balance').textContent = 'Rs. ' + getVault();
}

function renderHistory() {
  const list = $('tx-list');
  const txs = getTxs();
  if (list) {
    list.innerHTML = '';
    txs.forEach(t => {
      const row = document.createElement('div');
      row.className = 'tx-row';
      row.textContent = `${t.dir === 'OUT' ? '-' : '+'}Rs. ${t.amt} | ${t.peer} | ${new Date(t.ts).toLocaleTimeString()} | ${t.status}`;
      list.appendChild(row);
    });
  }
  if ($('pending-count')) $('pending-count').textContent = txs.filter(t => t.status === 'OFFLINE_VERIFIED').length;
}

function showReceipt(t) {
  $('rc-amount').textContent = `${t.dir === 'OUT' ? '-' : '+'} Rs. ${t.amt}`;
  $('rc-parties').textContent = t.dir === 'OUT' ? `To: ${t.peer}` : `From: ${t.peer}`;
  $('rc-txid').textContent = `TX: ${t.id}`;
  $('rc-status').textContent = t.status;
  $('modal-receipt').classList.remove('hidden');
}

// ----- QR drawing and scanning -----
function drawQR(elId, text) {
  const el = $(elId);
  el.innerHTML = '';
  new QRCode(el, { text, width: 260, height: 260, correctLevel: QRCode.CorrectLevel.L });
}

let scanner = null;
async function stopScan() {
  const s = scanner;
  scanner = null;
  if (s) { try { await s.stop(); s.clear(); } catch (e) {} }
}
async function startScan(elId, onText) {
  await stopScan();
  scanner = new Html5Qrcode(elId);
  try {
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, async text => {
      if (!scanner) return;
      await stopScan();
      onText(text);
    });
  } catch (err) {
    scanner = null;
    alert('Camera error: ' + err);
  }
}

// ----- RECEIVER -----
async function generateRequestQR() {
  const amt = Number($('receive-amount').value);
  if (!Number.isInteger(amt) || amt <= 0) {
    $('sms-result').textContent = 'Enter a whole amount above 0';
    return;
  }
  const req = {
    r: await getMyId(), a: amt,
    t: Math.random().toString(16).slice(2, 8),
    ts: Date.now(), c: await getMyCard()
  };
  const text = JSON.stringify(req);
  drawQR('qr-box', text);
  $('qr-raw').textContent = text;
}

// Shared by QR proof now, and by the SMS parser in Phase 5
async function receivePacket(raw) {
  try {
    const [packet, card] = raw.trim().split('#');
    if (card) { try { await addContactFromCard(card); } catch (e) {} }
    const tx = parsePacket(packet);
    if (!tx) return { ok: false, reason: 'Bad packet' };
    if (tx.to !== await getMyId()) return { ok: false, reason: 'Not addressed to you' };
    const v = await verifyTx(tx);
    if (!v.ok) return v;
    if (isReplay(tx.from, tx.nonce)) return { ok: false, reason: 'Replay: already processed' };
    recordNonce(tx.from, tx.nonce);
    setBalance(getBalance() + tx.amt);
    const rec = { id: `${tx.from}-${tx.nonce}`, dir: 'IN', peer: tx.from, amt: tx.amt,
                  src: tx.src, ts: Date.now(), status: 'OFFLINE_VERIFIED', packet };
    addTx(rec);
    showReceipt(rec);
    return { ok: true, tx };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

async function handleProof(text) {
  const r = await receivePacket(text);
  $('sms-result').textContent = r.ok ? `Received Rs. ${r.tx.amt} from ${r.tx.from}` : 'Rejected: ' + r.reason;
}

// ----- SENDER -----
let pendingPay = null;

async function onRequestScanned(text) {
  try {
    const req = JSON.parse(text);
    const id = await addContactFromCard(req.c);
    if (id !== req.r) throw new Error('Card does not match receiver');
    const amt = Number(req.a);
    if (!Number.isInteger(amt) || amt <= 0) throw new Error('Bad amount');
    if (id === await getMyId()) throw new Error('Cannot pay yourself');
        if (payFromVault) {
      if (!vaultUnlocked) throw new Error('Unlock the Vault first');
      const chk = vaultCheck(amt);
      if (!chk.ok) throw new Error(chk.reason);
    } else if (amt > getBalance()) throw new Error('Insufficient balance');
    pendingPay = { to: id, amt };
    $('tx-summary').textContent = `Pay Rs. ${amt} to ${id}?`;
  } catch (e) {
    pendingPay = null;
    $('tx-summary').textContent = 'Error: ' + e.message;
  }
}

async function confirmPayment() {
  if (!pendingPay) return;
  const { to, amt } = pendingPay;
  pendingPay = null;
  const src = payFromVault ? 'V' : 'M';
  if (src === 'V') {
    const chk = vaultCheck(amt);
    if (!chk.ok) { $('tx-summary').textContent = chk.reason; return; }
  } else if (amt > getBalance()) {
    $('tx-summary').textContent = 'Insufficient balance';
    return;
  }
  const tx = await signTx({ to, amt, src });
  const packet = buildPacket(tx);
  if (src === 'V') vaultSpend(amt); else setBalance(getBalance() - amt);
  const rec = { id: `${tx.from}-${tx.nonce}`, dir: 'OUT', peer: to, amt,
                src, ts: Date.now(), status: 'OFFLINE_VERIFIED', packet };
  addTx(rec);
  const proof = packet + '#' + await getMyCard();
  drawQR('proof-qr-box', proof);
  $('proof-raw').textContent = proof;
  $('sms-packet').textContent = packet;
  updateBytes(packet);
  $('tx-summary').textContent = 'Signed. Show the QR below to the receiver.';
  showReceipt(rec);
}


// ----- Button wiring -----
const actions = {
  'btn-receive': () => showScreen('screen-receive'),
  'btn-send': () => showScreen('screen-send'),
  'btn-gen-qr': generateRequestQR,
  'btn-scan': () => startScan('scanner-box', onRequestScanned),
  'btn-scan-proof': () => startScan('receive-scanner-box', handleProof),
  'btn-confirm': confirmPayment,
  'btn-paste-request': () => onRequestScanned($('paste-request').value.trim()),
  'btn-paste-proof': () => handleProof($('paste-proof').value.trim()),
  'rc-close': () => $('modal-receipt').classList.add('hidden')
};
document.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (btn && actions[btn.id]) actions[btn.id]();
});
// ---------- PHASE 5: SMS + CONTACTS ----------
function updateBytes(packet) {
  const n = smsLength(packet);
  const el = $('sms-bytes');
  el.textContent = `${n} / 160 chars — ${n <= 160 ? '1 SMS frame' : 'TOO LONG'}`;
  el.style.color = n <= 160 ? 'green' : 'red';
}

function sendViaSms() {
  const packet = $('sms-packet').textContent;
  const num = $('sms-number').value.trim();
  if (!packet) { alert('Sign a payment first'); return; }
  if (!num) { alert('Enter the receiver phone number'); return; }
  location.href = smsLink(num, packet);
}

async function copyPacket() {
  try { await navigator.clipboard.writeText($('sms-packet').textContent); }
  catch (e) { alert('Copy failed'); }
}

let lastAck = '';
async function parseIncomingSms() {
  const r = await receivePacket($('sms-input').value.trim());
  if (r.ok) {
    lastAck = buildAck(`${r.tx.from}-${r.tx.nonce}`, getBalance());
    $('sms-result').textContent = `Verified offline: Rs. ${r.tx.amt} from ${r.tx.from}`;
    $('ack-box').textContent = lastAck;
  } else {
    $('sms-result').textContent = 'Rejected: ' + r.reason;
    $('ack-box').textContent = '';
  }
}

function sendAck() {
  const num = $('ack-number').value.trim();
  if (!lastAck || !num) { alert('Verify an SMS first and enter the sender number'); return; }
  location.href = smsLink(num, lastAck);
}

async function showMyCard() {
  const c = await getMyCard();
  drawQR('card-qr-box', c);
  $('card-raw').textContent = c;
}

async function addContact(text) {
  try {
    const id = await addContactFromCard(text.trim());
    $('contact-result').textContent = 'Added contact ' + id;
  } catch (e) {
    $('contact-result').textContent = 'Error: ' + e.message;
  }
}

Object.assign(actions, {
  'btn-send-sms': sendViaSms,
  'btn-copy-sms': copyPacket,
  'btn-parse-sms': parseIncomingSms,
  'btn-send-ack': sendAck,
  'btn-my-card': showMyCard,
  'btn-scan-contact': () => startScan('card-scanner-box', addContact),
  'btn-paste-contact': () => addContact($('paste-contact').value)
});
Object.assign(actions, {
  'btn-vault-unlock': vaultUnlockClick,
  'btn-vault-fund': vaultFund,
  'btn-vault-pay': vaultPayStart,
  'btn-sos-add': sosAddContact,
  'btn-sos': sosSend
});
// ---------- PHASE 7: SYNC ----------
const API_URL = 'https://YOUR-TUNNEL.trycloudflare.com';
let syncing = false;

async function syncNow() {
  if (syncing || !walletUnlocked) return;
  const msg = t => { if ($('sync-msg')) $('sync-msg').textContent = t; };
  if (!navigator.onLine) { msg('Offline. Will sync later.'); return; }
  syncing = true;
  try {
    await initKeys();
    const txs = getTxs()
      .filter(t => t.dir === 'OUT' && t.status === 'OFFLINE_VERIFIED')
      .map(t => ({ packet: t.packet, ts: t.ts }));
    const res = await fetch(API_URL + '/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ card: await getMyCard(), balance: getBalance(), txs })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    const all = getTxs();
    let note = '';
    all.forEach(t => {
      if (t.dir === 'OUT') {
        const r = data.results.find(x => x.id === t.id);
        if (r && r.status !== 'RETRY') t.status = r.status;
        if (r && r.reason) note = ' | ' + r.reason;
      } else if (data.settled.includes(t.id)) t.status = 'SYNCED';
    });
    localStorage.setItem(TX_KEY, JSON.stringify(all));
    renderHistory();
    msg(`Synced. Server balance: Rs. ${data.balance}${note}`);
  } catch (e) {
    msg('Sync failed: ' + e.message);
  } finally {
    syncing = false;
  }
}
actions['btn-sync'] = syncNow;
window.addEventListener('online', () => setTimeout(syncNow, 1000));