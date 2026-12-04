// Connects the Jugaad Pay design to the wallet logic. Must load after app.js.
(function () {
  const money = n => 'Rs. ' + Number(n).toLocaleString('en-PK');
  const badge = s => 'badge ' + (s === 'SYNCED' ? 'green' : s === 'REJECTED' ? 'red' : 'yellow');
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };

  // Splash
  setTimeout(() => $('screen-splash').classList.add('hidden'), 1500);

  // Bottom navigation goes through the app's own showScreen (keeps the lock and vault rules)
  const baseShow = window.showScreen;
  window.showScreen = id => {
    baseShow(id);
    document.querySelectorAll('.nav button').forEach(b =>
      b.classList.toggle('active', !$(b.dataset.screen).classList.contains('hidden')));
  };
  document.querySelectorAll('.nav button').forEach(b =>
    b.addEventListener('click', () => showScreen(b.dataset.screen)));

  window.renderDots = () => document.querySelectorAll('#pin-dots .dot')
    .forEach((d, i) => d.classList.toggle('filled', i < pinEntered.length));

  window.renderBalances = () => {
    $('main-balance').textContent = money(getBalance());
    $('vault-balance').textContent = money(getVault());
    $('vault-balance-2').textContent = money(getVault());
    if (walletUnlocked) getMyId().then(id => ($('profile-id').textContent = id)).catch(() => {});
  };

  window.renderHistory = () => {
    const txs = getTxs();
    const list = $('tx-list');
    list.innerHTML = '';
    if (!txs.length) list.appendChild(el('p', 'lbl', 'No payments yet'));
    txs.forEach(t => {
      const out = t.dir === 'OUT';
      const left = el('div');
      left.append(
        el('strong', '', (out ? 'To ' : 'From ') + t.peer),
        el('div', 'lbl', new Date(t.ts).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + (t.src === 'V' ? ' · Vault' : ''))
      );
      const right = el('div', 'r');
      right.append(el('strong', '', (out ? '- ' : '+ ') + money(t.amt)), el('span', badge(t.status), t.status));
      const row = el('div', 'tx-row');
      row.append(left, right);
      list.appendChild(row);
    });
    $('pending-count').textContent = txs.filter(t => t.status === 'OFFLINE_VERIFIED').length;
  };

  const baseReceipt = window.showReceipt;
  window.showReceipt = t => {
    baseReceipt(t);
    $('rc-txid').textContent = t.id;
    $('rc-status').className = badge(t.status);
  };

  // Vault: show the controls only while unlocked
  const showVault = () => {
    $('vault-content').classList.toggle('hidden', !vaultUnlocked);
    $('vault-lock-card').classList.toggle('hidden', vaultUnlocked);
  };
  const baseVault = window.renderVault;
  window.renderVault = () => {
    baseVault();
    $('vault-day-fill').style.width = Math.min(100, vaultSpentToday() / VAULT_DAY_LIMIT * 100) + '%';
    renderBalances();
    showVault();
  };
  const baseLock = window.vaultLock;
  window.vaultLock = () => { baseLock(); showVault(); };
  const baseUnlock = actions['btn-vault-unlock'];
  actions['btn-vault-unlock'] = async () => { await baseUnlock(); renderVault(); };
})();
