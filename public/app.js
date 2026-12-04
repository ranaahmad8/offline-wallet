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

document.addEventListener('DOMContentLoaded', () => {
  updatePill();
  showScreen('screen-lock');
});