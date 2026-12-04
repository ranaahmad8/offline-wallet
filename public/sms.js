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
// '|' and a few symbols cost 2 characters in GSM-7 SMS encoding
const GSM_EXT = '|^{}[]~\\€';
function smsLength(s) {
  let n = 0;
  for (const ch of s) n += GSM_EXT.includes(ch) ? 2 : 1;
  return n;
}

function smsLink(number, body) {
  const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? '&' : '?';
  return `sms:${number}${sep}body=${encodeURIComponent(body)}`;
}

function buildAck(txId, bal) {
  return `ACK|TX:${txId}|BAL:${bal}|OK`;
}