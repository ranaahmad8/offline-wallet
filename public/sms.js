function buildPacket(tx) {
  return `PAY|FROM:${tx.from}|TO:${tx.to}|AMT:${tx.amt}|N:${tx.nonce}|SRC:${tx.src}|SIG:${tx.sig}`;
}

function parsePacket(str) {
  const parts = str.trim().split('|');
  if (parts[0] !== 'PAY') return null;
  const f = {};
  parts.slice(1).forEach(p => {
    const i = p.indexOf(':');
    if (i > 0) f[p.slice(0, i)] = p.slice(i + 1);
  });
  const amt = Number(f.AMT), nonce = Number(f.N);
  if (!f.FROM || !f.TO || !f.SRC || !f.SIG) return null;
  if (!Number.isInteger(amt) || amt <= 0 || !Number.isInteger(nonce)) return null;
  return { from: f.FROM, to: f.TO, amt, nonce, src: f.SRC, sig: f.SIG };
}