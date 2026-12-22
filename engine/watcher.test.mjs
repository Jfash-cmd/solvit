// Runs the real Demo Bank and real watcher against a PRETEND node. No network, no NOID.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createServer } from 'node:http'; import { createHash } from 'node:crypto'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { startBank } from './bank.mjs'; import { startWatcher } from './watcher.mjs'; import { decide, readSigned } from './rules.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function world(t) {
  const dir = mkdtempSync(join(tmpdir(), 'solvit-')), n = { tip: 1000, me: 'watcher', slots: [], calls: [], id: 1, down: false }, objs = new Map();
  const put = (owner, value) => n.slots.push({ slot_index: n.id, value, creation_id: n.id++, owner, empty: false });
  const close = (c, id, to) => { const i = n.slots.findIndex(s => s.creation_id === id && s.owner === c.address); if (i < 0) throw new Error('spent'); const [s] = n.slots.splice(i, 1); put(to, s.value - 5800); };
  const api = {
    walletActiveAddress: () => ({ address: n.me }), getContractProtocol: () => ({ tip_height: n.tip }),
    createObject: d => { const x = d.definition, hex = JSON.stringify(x), o = { ...x, opening_hex: hex, address: 'o1' + createHash('sha256').update(hex).digest('hex') }; objs.set(hex, o); return o; },
    getObjectInstances: (hex, from, lim) => { const all = n.slots.filter(s => s.owner === objs.get(hex).address && s.slot_index >= from); return { slots: all.slice(0, lim), next_slot: all[lim]?.slot_index ?? null }; },
    previewObjectCall: q => { const c = objs.get(q.opening_hex), rec = n.tip + 1 >= c.deadline_height; return { txid: 'tx' + q.creation_id, recovery: rec, authority: rec ? c.recovery_authority : c.claim_authority, payout: { address: rec ? c.recovery_recipient : c.claim_recipient }, call_height: n.tip + 1 }; },
    walletCallObject: q => { const c = objs.get(q.opening_hex); if (n.tip + 1 >= c.deadline_height || c.claim_authority !== n.me) throw new Error('not the authority'); n.calls.push(c.address); close(c, q.creation_id, c.claim_recipient); return { transaction: { txid: q.expected_txid } }; },
  };
  const srv = createServer(async (q, r) => { let b = ''; for await (const x of q) b += x; const { method, params } = JSON.parse(b); let out; try { if (n.down) throw new Error('down'); out = { result: api[method.slice(9)](...params) }; } catch (e) { out = { error: { message: e.message } }; } r.end(JSON.stringify(out)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const bank = await startBank({ port: 0, dir }), bankUrl = `http://127.0.0.1:${bank.port}`;
  const boot = () => startWatcher({ port: 0, dir, bank: bankUrl, node: `http://127.0.0.1:${srv.address().port}`, every: 15, log: () => {} });
  let w = await boot();
  t.after(async () => { await w.close(); await bank.close(); srv.closeAllConnections(); srv.close(); rmSync(dir, { recursive: true, force: true }); });
  const http = async (base, path, body, headers = {}) => { const r = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : { headers }); return { status: r.status, body: await r.json() }; };
  const W = (p, b, h) => http(`http://127.0.0.1:${w.port}`, p, b, h), B = (p, b, h) => http(bankUrl, p, b, h);
  const get = async code => (await W('/sale?code=' + code)).body;
  const until = async (code, status) => { for (let i = 0; i < 200; i++) { const s = await get(code); if (s.status === status) return s; await sleep(15); } assert.fail(`${code} is "${(await get(code)).status}", wanted "${status}"`); };
  const order = { seller: 'seller', buyer: 'buyer', ngn: 5000, noid: 1_000_000, payBlocks: 10, holdBlocks: 10, recheckBlocks: 20 };
  const make = async (fund = true) => { const { body } = await W('/sales', order); if (fund) put(body.contracts.lock.address, 1_000_000); return body; };
  const act = (s, k, to) => { const c = objs.get(s.contracts[k].opening_hex), x = n.slots.find(y => y.owner === c.address); close(c, x.creation_id, to); };
  const got = who => n.slots.filter(s => s.owner === who).reduce((a, s) => a + s.value, 0);
  return { n, W, B, get, until, make, act, got, put, order, restart: async () => { await w.close(); w = await boot(); } };
}
const pay = (code, ngn = 5000) => ({ code, ngn });
test('honest sale: paid, held, collected', async t => { const x = await world(t), s = await x.make(); await x.until(s.code, 'wait: payment'); await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); assert.equal(x.got('buyer'), 0);
  x.n.tip = s.holdUntil; await x.until(s.code, 'hold over: buyer can collect'); x.act(s, 'hold', 'buyer'); await x.until(s.code, 'sold'); assert.equal(x.n.calls.length, 1); });
test('wrong amount, wrong code and small deposits do nothing', async t => { const x = await world(t), s = await x.make(); await x.B('/pay', pay(s.code, 4999)); await x.B('/pay', pay('S-9999')); await sleep(150); assert.equal(x.n.calls.length, 0); assert.equal((await x.get(s.code)).status, 'wait: payment');
  await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); });
test('too little NOID locked is never moved', async t => { const x = await world(t), s = await x.make(false); x.put(s.contracts.lock.address, 900_000); await x.B('/pay', pay(s.code)); await sleep(200); assert.equal(x.n.calls.length, 0); });
test('never paid: seller takes back, late payment changes nothing', async t => { const x = await world(t), s = await x.make(); await x.until(s.code, 'wait: payment'); x.n.tip = s.payBy; await x.until(s.code, 'expired: seller can take back'); await x.B('/pay', pay(s.code)); await x.until(s.code, 'too late to confirm'); assert.equal(x.n.calls.length, 0); x.act(s, 'lock', 'seller'); await x.until(s.code, 'returned to seller'); });
test('fake payment, frozen: buyer gets nothing', async t => { const x = await world(t), s = await x.make(); await x.B('/fake', pay(s.code)); await x.until(s.code, 'holding'); x.act(s, 'hold', s.contracts.recheck.address); await x.until(s.code, 'rechecking'); await sleep(100); assert.equal(x.got('buyer'), 0);
  x.n.tip = s.recheckUntil; await x.until(s.code, 'not found: seller can take back'); x.act(s, 'recheck', 'seller'); await x.until(s.code, 'returned to seller'); });
test('paid then reversed, frozen: buyer gets nothing', async t => { const x = await world(t), s = await x.make(), p = await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); await x.B('/reverse', { payment: p.body.payment }); x.act(s, 'hold', s.contracts.recheck.address); await x.until(s.code, 'rechecking'); await sleep(100); assert.equal(x.got('buyer'), 0); });
test('dishonest freeze after a real payment: buyer still paid', async t => { const x = await world(t), s = await x.make(); await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); x.act(s, 'hold', s.contracts.recheck.address); await x.until(s.code, 'sold'); assert.ok(x.got('buyer') > 980_000); });
test('seller cannot distract the watcher with extra NOID in Lock', async t => { const x = await world(t), s = await x.make(); await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); x.n.tip = s.payBy; x.put(s.contracts.lock.address, 1_000_000); x.act(s, 'hold', s.contracts.recheck.address); for (let i = 0; i < 100 && !x.got('buyer'); i++) await sleep(15); assert.ok(x.got('buyer') > 980_000); });
test('100 dust deposits in every contract do not stop a sale', async t => { const x = await world(t), s = await x.make(false); for (const c of Object.values(s.contracts)) for (let i = 0; i < 100; i++) x.put(c.address, 1); x.put(s.contracts.lock.address, 1_000_000); await x.B('/pay', pay(s.code)); await x.until(s.code, 'holding'); });
test('two sales at once stay separate', async t => { const x = await world(t), a = await x.make(), b = await x.make(); assert.notEqual(a.contracts.lock.address, b.contracts.lock.address); await x.B('/pay', pay(b.code)); await x.until(b.code, 'holding'); assert.equal((await x.get(a.code)).status, 'wait: payment'); });
test('restart and node outage: nothing lost, nothing sent twice', async t => { const x = await world(t), s = await x.make(); await x.until(s.code, 'wait: payment'); x.n.down = true; await x.B('/pay', pay(s.code)); await sleep(100); x.n.down = false; await x.until(s.code, 'holding'); await x.restart(); await sleep(150); assert.equal(x.n.calls.length, 1); assert.equal((await x.get(s.code)).status, 'holding'); });
test('bad input and other websites are refused', async t => { const x = await world(t); for (const bad of [{ ngn: -1 }, { ngn: 1.5 }, { noid: 1 }, { payBlocks: 1 }, { buyer: 'seller' }, { seller: 'watcher' }]) assert.equal((await x.W('/sales', { ...x.order, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await x.W('/sales', x.order, { origin: 'https://evil.example' })).status, 403); assert.equal((await x.B('/pay', pay("S-1'--"))).status, 400); assert.equal((await x.B('/pay', pay('S-107'), { 'content-type': 'text/plain' })).status, 415); });
test('altered bank message is rejected', async t => { const x = await world(t); await x.B('/pay', pay('S-107')); const [m] = (await x.B('/messages')).body, k = (await x.B('/key')).body.publicKey; assert.equal(readSigned(m, k).ngn, 5000); assert.equal(readSigned({ ...m, body: m.body.replace('5000', '9000') }, k), null); });
test('watcher stops acting in the last two blocks', () => { const sale = { noid: 1, ngn: 5, payBy: 100, holdUntil: 200, recheckUntil: 300, paid_msg: 1 }; const lock = { value: 1 }, recheck = { value: 1 };
  assert.equal(decide({ sale, live: { lock }, next: 98 }), 'move to hold'); assert.equal(decide({ sale, live: { lock }, next: 99 }), 'too late to confirm'); assert.equal(decide({ sale, live: { recheck }, next: 298, ledger: [5] }), 'pay buyer'); assert.equal(decide({ sale, live: { recheck }, next: 299, ledger: [5] }), 'too late to confirm'); assert.equal(decide({ sale, live: { recheck }, next: 300, ledger: [5] }), 'not found: seller can take back'); });
