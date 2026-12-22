// The watcher's decisions, kept separate from the network so every case can be tested.
import { verify } from 'node:crypto';

// Returns the message only if the bank really signed it.
export function readSigned(m, publicKey) {
  try { return verify(null, Buffer.from(m.body), publicKey, Buffer.from(m.sig, 'base64')) ? JSON.parse(m.body) : null; } catch { return null; }
}
// What does a "paid" message mean for this sale?
export function matchPayment(msg, sale) {
  if (!sale) return 'unknown code';
  if (sale.paid_msg) return 'already paid';
  if (msg.ngn !== sale.ngn) return 'wrong amount';
  return 'match';
}
// Where should the watcher act now? `next` is the earliest block a transaction could land in.
// It never acts in a contract's last two blocks: landing late would fail anyway.
export function decide({ sale, live, next, ledger }) {
  if (live.lock) {
    if (live.lock.value < sale.noid) return 'wait: too little NOID locked';
    if (!sale.paid_msg) return next >= sale.payBy ? 'expired: seller can take back' : 'wait: payment';
    return next + 2 > sale.payBy ? 'too late to confirm' : 'move to hold';
  }
  if (live.hold) return next >= sale.holdUntil ? 'hold over: buyer can collect' : 'holding';
  if (live.recheck) {
    if (next >= sale.recheckUntil) return 'not found: seller can take back';
    if (!ledger?.includes(sale.ngn)) return 'rechecking';
    return next + 2 > sale.recheckUntil ? 'too late to confirm' : 'pay buyer';
  }
  return 'nothing locked';
}
