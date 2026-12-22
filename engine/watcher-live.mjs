// One honest sale with REAL NOID: you lock it, the real watcher sees the Demo Bank payment and moves it, the buyer collects.
// Needs both nodes running and synced. Usage: node watcher-live.mjs --spend   (without --spend: checks only, nothing moves)
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { client } from './rpc.mjs'; import { verifySale } from './contracts.mjs'; import { startBank } from './bank.mjs'; import { startWatcher } from './watcher.mjs';
const CLI = process.env.PARANO1D_CLI || fileURLToPath(new URL('../node-check/core/parano1d-cli.exe', import.meta.url)), SELLER = 'http://127.0.0.1:9601', WATCHER = 'http://127.0.0.1:9611', spend = process.argv.includes('--spend');
const cli = (...a) => execFileSync(CLI, ['--rpc', SELLER, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), sleep = ms => new Promise(r => setTimeout(r, ms)), rpc = client(SELLER);
const use = async i => { for (let n = 0; ; n++) try { return cli('address', '--use', String(i)); } catch (e) { if (n > 60 || !/pending/.test(e.message)) throw e; await sleep(4000); } };
const [a, b] = await Promise.all([rpc, client(WATCHER)].map(r => r('getContractProtocol').then(x => x.tip_height)));
console.log(`Seller node at block ${a}, watcher node at block ${b}`);
if (!a || !b || Math.abs(a - b) > 2) { console.log('The nodes are not level yet. Try again in a few minutes.'); process.exit(1); }
const [seller, , buyer] = cli('address', '--list').match(/o1[a-z0-9]{50,}/g), dir = mkdtempSync(join(tmpdir(), 'solvit-live-'));
const bank = await startBank({ port: 0, dir }), w = await startWatcher({ port: 0, dir, bank: `http://127.0.0.1:${bank.port}`, node: WATCHER });
const http = async (port, path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const until = async status => { for (let i = 0; i < 400; i++) { const s = await http(w.port, '/sale?code=' + sale.code); if (s.status === status) return s; await sleep(3000); } throw new Error(`never reached "${status}"`); };
let sale, code = 0;
try {
  sale = await http(w.port, '/sales', { seller, buyer, ngn: 5000, noid: 200_000, payBlocks: 12, holdBlocks: 4, recheckBlocks: 12 });
  const terms = { nonce: sale.nonce, seller, buyer, watcher: w.address, payBy: sale.payBy, holdUntil: sale.holdUntil, recheckUntil: sale.recheckUntil };
  if (!(await verifySale(terms, sale.contracts.lock.address, rpc))) throw new Error('The two nodes disagree about the contract');
  console.log(`ok  ${sale.code}: both nodes agree on the contract address. The watcher has its own wallet`);
  await until('waiting for the seller to lock NOID'); console.log('ok  The watcher reads the live chain and is waiting');
  if (!spend) console.log('Checks passed. No NOID moved.');
  else {
    await use(0); const f = await rpc('walletFundObject', sale.contracts.lock.opening_hex, 200_000, 0, seller); console.log('Seller locked 0.2 NOID, tx', f.txid);
    await until('wait: payment'); await http(bank.port, '/pay', { code: sale.code, ngn: 5000 }); console.log('Buyer paid NGN 5,000 in the Demo Bank');
    await until('holding'); console.log('ok  The watcher moved the NOID into the safety hold by itself');
    await until('hold over: buyer can collect'); await use(2);
    const hold = (await http(w.port, '/sale?code=' + sale.code)).contracts.hold, x = (await rpc('getObjectInstances', hold.opening_hex, 0, 64)).slots[0];
    const req = { opening_hex: hold.opening_hex, slot_index: x.slot_index, creation_id: x.creation_id, terminal: true, payout: null, fee_micronoid: 0 }, p = await rpc('previewObjectCall', req);
    if (p.payout.address !== buyer) throw new Error('Wrong destination');
    const r = await rpc('walletCallObject', { ...req, expected_txid: p.txid, expected_authority: buyer, expected_call_height: p.call_height }); console.log('Buyer collected, tx', r.transaction.txid);
    await until('sold'); console.log('\nPASS  Paid, held and released. The watcher worked with real NOID.');
  }
} catch (e) { code = 1; console.log('\nFAIL ', e.message); if (spend && sale) console.log('Keep this. The NOID stays in its contract:', JSON.stringify({ code: sale.code, dir, payBy: sale.payBy, holdUntil: sale.holdUntil, recheckUntil: sale.recheckUntil })); }
if (spend) await use(0).catch(() => {});
await w.close(); await bank.close(); process.exit(code);
