// Checks Solvit's test sales on mainnet (real NOID, our own addresses) against public Parano1d data. No node, wallet, key or install needed.
//   node engine/verify-mainnet.mjs
// For each sale it checks that every transaction is confirmed, that each contract's NOID went to the next
// contract in the chain, and that the last step paid the buyer or returned the seller's NOID.
import { readFile } from 'node:fs/promises';
const SELLER = 'o1r2k263y67w8v2003qpr3dfpkfzxf0ec6vgex3zndhq2n07m7cpaq7dphvu', BUYER = 'o1vda4td5a5ye3ul2c5mu0432n4f2cjthkngpq7rclg3amdckk5qssvpx403';
const sales = JSON.parse(await readFile(new URL('../docs/mainnet-sales.json', import.meta.url), 'utf8')), noid = n => (Number(n) / 1e6).toFixed(4);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(tx) { for (let i = 0; ; i++) { const r = await fetch(`https://api.noidium.com/v1/wallet/tx/${tx}?detail=1`, { signal: AbortSignal.timeout(15_000) }); if (r.ok) return r.json(); if (i > 4) throw new Error(`public API answered ${r.status}`); await sleep(1000 * (Number(r.headers.get('retry-after')) || 1)); } }
let bad = 0, checked = 0, fees = 0;
for (const { sale, steps } of sales) {
  const problems = []; let at = null, path = [], start = 0, paid = 0, first = 0, last = 0;
  for (const { to, tx } of steps) {
    const d = await get(tx), r = d.receipt; checked++;
    if (d.status !== 'confirmed' || !r) { problems.push(`${tx.slice(0, 8)} is not confirmed`); break; }
    fees += Number(r.fee_micronoid); first ||= r.block_height; last = r.block_height;
    if (to === 'lock') { const t = r.transfers.find(t => t.from === SELLER && t.to !== SELLER); if (!t) { problems.push('seller did not lock'); break; } at = t.to; start = paid = t.amount_micronoid; path.push('Lock'); continue; }
    const t = r.transfers[0];
    if (r.kind !== 'contract_close' || r.transfers.length !== 1) problems.push(`${tx.slice(0, 8)} is not a single contract close`);
    if (t.from !== at) problems.push(`${to}: NOID came from the wrong place`);
    if (to === 'buyer' && t.to !== BUYER) problems.push('the buyer was not paid'); if (to === 'seller' && t.to !== SELLER) problems.push('the seller was not repaid');
    if (Number(paid) - Number(r.fee_micronoid) !== Number(t.amount_micronoid)) problems.push(`${to}: amounts do not add up`);
    at = t.to; paid = t.amount_micronoid; path.push({ hold: 'Hold', recheck: 'Recheck', buyer: 'Buyer', seller: 'Seller' }[to]);
  }
  if (problems.length) bad++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${sale}: ${path.join(' > ')}, ${noid(start)} locked, ${noid(paid)} paid out, blocks ${first} to ${last}${problems.length ? '\n     ' + problems.join('; ') : ''}`);
}
console.log(`\n${sales.length - bad} of ${sales.length} sales check out. ${checked} transactions, ${noid(fees)} NOID in network fees.`);
process.exitCode = bad ? 1 : 0;
