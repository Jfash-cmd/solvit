// Structure checks on a real node. Creates terms only: nothing is broadcast and no NOID moves.
import assert from 'node:assert/strict';
import { rpc } from './rpc.mjs';
import { buildSale, verifySale } from './contracts.mjs';
const [seller, buyer, watcher, other] = process.argv.slice(2);
const terms = { nonce: 1, seller, buyer, watcher, payBy: 500_000, holdUntil: 500_060, recheckUntil: 502_940 };
const s = await buildSale(terms);
const ok = (name, fn) => { fn(); console.log('ok  ', name); };
ok('Lock pays only Hold, or the seller after the deadline', () => { assert.equal(s.lock.claim_recipient, s.hold.address); assert.equal(s.lock.recovery_recipient, seller); assert.equal(s.lock.claim_authority, watcher); });
ok('Hold pays only Recheck, or the buyer after the deadline', () => { assert.equal(s.hold.claim_recipient, s.recheck.address); assert.equal(s.hold.recovery_recipient, buyer); assert.equal(s.hold.claim_authority, seller); assert.equal(s.hold.recovery_authority, buyer); });
ok('Recheck pays only the buyer, or the seller after the deadline', () => { assert.equal(s.recheck.claim_recipient, buyer); assert.equal(s.recheck.recovery_recipient, seller); });
ok('The watcher is never a destination', () => { for (const c of Object.values(s)) assert.ok(![c.claim_recipient, c.recovery_recipient].includes(watcher)); });
ok('No contract allows partial payouts or open recipients', () => { for (const c of Object.values(s)) assert.deepEqual([c.claim_can_continue, c.recovery_can_continue, c.unrestricted_payout_recipient, c.claim_can_close, c.recovery_can_close], [false, false, false, true, true]); });
assert.ok(await verifySale(terms, s.lock.address)); console.log('ok   The buyer can rebuild and confirm the same address');
for (const [name, change] of Object.entries({ 'different buyer': { buyer: other }, 'shorter hold': { holdUntil: 500_001 }, 'different watcher': { watcher: other }, 'next sale': { nonce: 2 } })) {
  assert.ok(!(await verifySale({ ...terms, ...change }, s.lock.address))); console.log('ok   Address changes with:', name);
}
await assert.rejects(buildSale({ ...terms, watcher: seller })); await assert.rejects(buildSale({ ...terms, holdUntil: 400_000 })); console.log('ok   Bad terms are refused');
console.log('tip', (await rpc('getContractProtocol')).tip_height);
