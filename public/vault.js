const V_PIN = 'wallet_vault_pin_hash';
const V_SALT = 'wallet_vault_salt';
const V_SPENT = 'wallet_vault_spent';
const V_CONTACTS = 'wallet_vault_contacts';
const VAULT_TX_LIMIT = 500;
const VAULT_DAY_LIMIT = 1500;

let vaultUnlocked = false;
let payFromVault = false;

const todayStr = () => new Date().toLocaleDateString('en-CA');
const vmsg = t => { const e = document.getElementById('vault-msg'); if (e) e.textContent = t; };

function setVaultBalance(n) {
  localStorage.setItem('wallet_vault_balance', String(n));
  renderBalances();
}

function vaultSpentToday() {
  const s = JSON.parse(localStorage.getItem(V_SPENT) || '{}');
  return s.date === todayStr() ? s.amt : 0;
}

function vaultSpend(amt) {
  const spent = vaultSpentToday() + amt;
  setVaultBalance(getVault() - amt);
  localStorage.setItem(V_SPENT, JSON.stringify({ date: todayStr(), amt: spent }));
  renderVault();
}

function vaultCheck(amt) {
  if (amt > VAULT_TX_LIMIT) return { ok: false, reason: `Over per-payment limit (Rs. ${VAULT_TX_LIMIT})` };
  if (vaultSpentToday() + amt > VAULT_DAY_LIMIT) return { ok: false, reason: `Over daily limit (Rs. ${VAULT_DAY_LIMIT})` };
  if (amt > getVault()) return { ok: false, reason: 'Insufficient Vault balance' };
  return { ok: true };
}

async function vaultHash(pin) {
  let s = localStorage.getItem(V_SALT);
  if (!s) {
    s = Array.from(crypto.getRandomValues(new Uint8Array(8))).map(b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(V_SALT, s);
  }
  return sha256(s + pin);
}

function renderVault() {
  const t = document.getElementById('vault-limit-tx');
  const d = document.getElementById('vault-limit-day');
  if (t) t.textContent = `Per-payment limit: Rs. ${VAULT_TX_LIMIT}`;
  if (d) d.textContent = `Today: Rs. ${vaultSpentToday()} / ${VAULT_DAY_LIMIT} used`;
  const list = document.getElementById('sos-list');
  if (list) list.textContent = getSosContacts().map(c => `${c.name}: ${c.phone}`).join('\n');
}

function vaultLock() {
  vaultUnlocked = false;
  state.vaultMode = false;
  updatePill();
}

// Called by showScreen on every screen change
function onScreenChange(id) {
  if (id === 'screen-vault') {
    renderVault();
    vmsg(vaultUnlocked ? 'Vault unlocked' : (localStorage.getItem(V_PIN) ? 'Enter Vault PIN' : 'Create a Vault PIN'));
    return;
  }
  if (id === 'screen-send' && payFromVault) return;
  payFromVault = false;
  vaultLock();
}

async function vaultUnlockClick() {
  const input = document.getElementById('vault-pin');
  const pin = input.value.trim();
  input.value = '';
  if (!/^\d{4}$/.test(pin)) { vmsg('Enter 4 digits'); return; }
  const stored = localStorage.getItem(V_PIN);
  if (!stored) {
    if (await hashPin(pin) === localStorage.getItem(PIN_KEY)) { vmsg('Use a different PIN from your main one'); return; }
    localStorage.setItem(V_PIN, await vaultHash(pin));
  } else if (await vaultHash(pin) !== stored) {
    vmsg('Wrong Vault PIN');
    return;
  }
  vaultUnlocked = true;
  state.vaultMode = true;
  updatePill();
  vmsg('Vault unlocked');
}

function vaultFund() {
  if (!vaultUnlocked) { vmsg('Unlock the Vault first'); return; }
  if (!navigator.onLine) { vmsg('Vault can only be funded while online'); return; }
  const amt = Number(document.getElementById('vault-amount').value);
  if (!Number.isInteger(amt) || amt <= 0) { vmsg('Enter a whole amount'); return; }
  if (amt > getBalance()) { vmsg('Not enough in main balance'); return; }
  setBalance(getBalance() - amt);
  setVaultBalance(getVault() + amt);
  vmsg(`Moved Rs. ${amt} into the Vault`);
}

function vaultPayStart() {
  if (!vaultUnlocked) { vmsg('Unlock the Vault first'); return; }
  payFromVault = true;
  showScreen('screen-send');
}

// ----- SOS -----
function getSosContacts() { return JSON.parse(localStorage.getItem(V_CONTACTS) || '[]'); }

function sosAddContact() {
  const name = document.getElementById('sos-name').value.trim();
  const phone = document.getElementById('sos-phone').value.trim();
  if (!name || !/^\+?\d{8,15}$/.test(phone)) { vmsg('Enter a name and a valid phone number'); return; }
  const all = getSosContacts();
  all.push({ name, phone });
  localStorage.setItem(V_CONTACTS, JSON.stringify(all));
  renderVault();
  vmsg('Contact saved');
}

async function sosSend() {
  const contacts = getSosContacts();
  if (!contacts.length) { vmsg('Save at least one emergency contact'); return; }
  const need = Number(document.getElementById('sos-amount').value);
  if (!Number.isInteger(need) || need <= 0) { vmsg('Enter the amount you need'); return; }
  const note = document.getElementById('sos-msg').value.replace(/\|/g, ' ').trim().slice(0, 40);
  const body = `SOS|FROM:${await getMyId()}|NEED:${need}|MSG:${note}`;
  document.getElementById('sos-packet').textContent = body;
  location.href = smsLink(contacts.map(c => c.phone).join(','), body);
}