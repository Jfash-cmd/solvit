// Runs every Solvit path with small amounts of REAL NOID, between addresses of one test wallet.
// Usage: node live-test.mjs --spend   (address 0 = seller, 1 = watcher, 2 = buyer, 3 = stranger)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendFileSync } from 'node:fs';
import { rpc } from './rpc.mjs';
import { buildSale } from './contracts.mjs';
if (!process.argv.includes('--spend')) { console.log('This spends real NOID on fees. Add --spend to run it.'); process.exit(1); }
const CLI = process.env.PARANO1D_CLI || fileURLToPath(new URL('../node-check/core/parano1d-cli.exe', import.meta.url));
const cli = (...a) => execFileSync(CLI, a, { encoding: 'utf8' });
const [seller, watcher, buyer, stranger] = cli('address', '--list').match(/o1[a-z0-9]{50,}/g);
const WHO = { seller: [0, seller], watcher: [1, watcher], buyer: [2, buyer], stranger: [3, stranger] };
const AMOUNT = 200_000, sleep = ms => new Promise(r => setTimeout(r, ms)), t0 = Date.now(), results = [];
const say = (...x) => { const l = `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${x.join(' ')}`; console.log(l); appendFileSync('live-test.log', l + '\n'); };
const tip = async () => (await rpc('getContractProtocol')).tip_height;
const until = async h => { while (await tip() + 1 < h) await sleep(4000); };
// The node refuses to change address while a transaction is pending, so wait for it.
const use = async i => { for (let n = 0; ; n++) { try { return cli('address', '--use', String(i)); } catch (e) { if (n > 60 || !/pending/.test(e.message)) throw e; await sleep(4000); } } };
let line = Promise.resolve(); // the node has one active address, so wallet actions take turns
const turn = f => { const p = line.then(f); line = p.catch(() => {}); return p; };
const live = async c => (await rpc('getObjectInstances', c.opening_hex, 0, 64)).slots[0];
async function arrives(c, name) { for (let i = 0; i < 90; i++) { const s = await live(c); if (s) return s; await sleep(4000); } throw new Error(`${name} never received the NOID`); }
async function gone(c, slot) { for (let i = 0; i < 90; i++) { if (!(await live(c))) return; await sleep(4000); } throw new Error('close was not confirmed'); }
const close = (who, c, label) => turn(async () => {
  const s = await live(c); if (!s) throw new Error('contract never funded'); await use(WHO[who][0]);
  const req = { opening_hex: c.opening_hex, slot_index: s.slot_index, creation_id: s.creation_id, terminal: true, payout: null, fee_micronoid: 0 };
  const seen = await rpc('previewObjectCall', req), a = Date.now();
  const r = await rpc('walletCallObject', { ...req, expected_txid: seen.txid, expected_authority: WHO[who][1], expected_call_height: seen.call_height });
  say(`${label}: submitted by ${who}, proof ${((Date.now() - a) / 1000).toFixed(1)}s, fee ${seen.fee_micronoid / 1e6}, tx ${r.transaction.txid}`);
  return { s, payout: seen.payout };
}).then(async x => { await gone(c, x.s); return x.payout; });
const refused = (who, c, label) => close(who, c, label).then(() => { throw new Error(`${label}: ${who} was NOT refused`); }, e => {
  if (!/is not the contract authority/.test(e.message)) throw e; say(`${label}: ${who} refused (${e.message.slice(0, 110)})`); });
const open = (nonce, name) => turn(async () => {
  await use(0); const h = await tip();
  const t = { payBy: h + 14, holdUntil: h + 22, recheckUntil: h + 34 };
  const sale = await buildSale({ nonce, seller, buyer, watcher, ...t }), a = Date.now();
  const r = await rpc('walletFundObject', sale.lock.opening_hex, AMOUNT, 0, seller);
  say(`${name}: locked 0.2 NOID, proof ${((Date.now() - a) / 1000).toFixed(1)}s, tx ${r.txid}, deadlines ${Object.values(t)}`);
  await arrives(sale.lock, 'Lock'); return { ...sale, ...t };
});
const expect = (p, addr) => { if (p.address !== addr) throw new Error(`paid ${p.address}, expected ${addr}`); };
const paths = {
  'Honest sale': async (n, x) => { const s = await open(n, x); await refused('seller', s.lock, x + ' / seller grabs early'); await refused('stranger', s.lock, x + ' / stranger claims');
    await close('watcher', s.lock, x + ' / paid'); await arrives(s.hold, 'Hold'); await refused('buyer', s.hold, x + ' / buyer collects early');
    await until(s.holdUntil); expect(await close('buyer', s.hold, x + ' / collect'), buyer); },
  'Never paid': async (n, x) => { const s = await open(n, x); await until(s.payBy); await refused('watcher', s.lock, x + ' / watcher too late'); expect(await close('seller', s.lock, x + ' / take back'), seller); },
  'Fake payment, frozen': async (n, x) => { const s = await open(n, x); await close('watcher', s.lock, x + ' / false paid'); await arrives(s.hold, 'Hold');
    await close('seller', s.hold, x + ' / freeze'); await arrives(s.recheck, 'Recheck'); await refused('seller', s.recheck, x + ' / seller grabs early');
    await until(s.recheckUntil); expect(await close('seller', s.recheck, x + ' / take back'), seller); },
  'Frozen, but really paid': async (n, x) => { const s = await open(n, x); await close('watcher', s.lock, x + ' / paid'); await arrives(s.hold, 'Hold');
    await close('seller', s.hold, x + ' / freeze'); await arrives(s.recheck, 'Recheck'); expect(await close('watcher', s.recheck, x + ' / confirmed'), buyer); },
};
if (process.argv.includes('--retry')) { // second run: finish the first run's unpaid sale and repeat the attacks it did not really test
  const all = { ...paths }; for (const k in paths) delete paths[k];
  paths['Never paid, taken back'] = async (n, x) => {
    const [from, payBy] = [Number(process.env.NONCE_FROM), 419298];
    for (let nonce = from; nonce < from + 12; nonce++) { const s = await buildSale({ nonce, seller, buyer, watcher, payBy, holdUntil: payBy + 8, recheckUntil: payBy + 20 });
      if (await live(s.lock)) { say(`${x}: found the locked NOID`); return expect(await close('seller', s.lock, x), seller); } }
    throw new Error('sale not found'); };
  paths['Attacks'] = async (n, x) => { const s = await open(n, x); await refused('stranger', s.lock, x + ' / stranger claims Lock'); await refused('buyer', s.lock, x + ' / buyer claims Lock unpaid');
    await close('watcher', s.lock, x + ' / paid'); await arrives(s.hold, 'Hold'); await refused('buyer', s.hold, x + ' / buyer collects early'); await refused('watcher', s.hold, x + ' / watcher moves Hold');
    await close('seller', s.hold, x + ' / freeze'); await arrives(s.recheck, 'Recheck'); await refused('seller', s.recheck, x + ' / seller grabs after freeze');
    expect(await close('watcher', s.recheck, x + ' / confirmed'), buyer); };
}
const base = Math.floor(Date.now() / 1000);
await Promise.all(Object.entries(paths).map(([name, f], i) => f(base + i, name).then(() => results.push([name, 'PASS']), e => results.push([name, 'FAIL ' + e.message]))));
await use(0); console.log('\nRESULTS'); for (const r of results) say(r.join(': '));
process.exit(results.every(r => r[1] === 'PASS') ? 0 : 1);
