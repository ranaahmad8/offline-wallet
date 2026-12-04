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

function showScreen(id) {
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
  showScreen('screen-home');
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