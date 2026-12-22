// A pretend Parano1d node for tests and practice. It follows the contract deadline and owner rules. No NOID exists here.
import { createServer } from 'node:http'; import { createHash } from 'node:crypto';
export async function startFakeNode({ blockMs = 0, sellerNoid = 5_000_000 } = {}) {
  const n = { tip: 1000, slots: [], calls: [], id: 1, down: false, failFund: false, queue: [] }, objs = new Map(), addr = w => 'o1' + createHash('sha256').update(w).digest('hex').slice(0, 58), wallet = [0, 1, 2].map(i => addr('user' + i)), me = { user: 0 }, watcher = addr('watcher');
  const put = (owner, value) => n.slots.push({ slot_index: n.id, value, creation_id: n.id++, owner, empty: false }), owned = o => n.slots.filter(s => s.owner === o);
  // With blocks on, changes land in the next block. Without, they land at once.
  const land = f => blockMs ? n.queue.push(f) : f(); put(wallet[0], sellerNoid);
  n.block = () => { n.tip++; const q = n.queue; n.queue = []; q.forEach(f => f()); }; const timer = blockMs ? setInterval(n.block, blockMs) : null;
  const facts = q => { const c = objs.get(q.opening_hex), rec = n.tip + 1 >= c.deadline_height; return { c, rec, authority: rec ? c.recovery_authority : c.claim_authority, to: rec ? c.recovery_recipient : c.claim_recipient }; };
  const api = who => { const active = () => who === 'user' ? wallet[me.user] : watcher; return {
    walletActiveAddress: () => ({ address: active() }), walletListAddresses: () => wallet.map((address, key_index) => ({ address, key_index })), getContractProtocol: () => ({ tip_height: n.tip }), getSlotsByOwner: o => owned(o),
    walletSetActiveAddress: i => { if (n.queue.length) throw new Error('cannot switch active address while a wallet transaction is pending'); me.user = i; return {}; },
    createObject: d => { const x = d.definition, hex = JSON.stringify(x), o = { ...x, opening_hex: hex, address: addr(hex) }; objs.set(hex, o); return o; },
    getObjectInstances: (hex, from, lim) => { const all = owned(objs.get(hex).address).filter(s => s.slot_index >= from); return { slots: all.slice(0, lim), next_slot: all[lim]?.slot_index ?? null }; },
    walletFundObject: (hex, amount) => { if (n.failFund) throw new Error('insufficient balance'); const have = owned(active()), sum = have.reduce((a, s) => a + s.value, 0); if (sum < amount + 9000) throw new Error('insufficient balance'); n.calls.push('fund'); land(() => { n.slots = n.slots.filter(s => s.owner !== have[0].owner); put(have[0].owner, sum - amount - 9000); put(objs.get(hex).address, amount); }); return { txid: createHash('sha256').update('f' + n.id + Math.random()).digest('hex') }; },
    previewObjectCall: q => { const f = facts(q); return { txid: createHash('sha256').update('c' + q.creation_id).digest('hex'), recovery: f.rec, authority: f.authority, payout: { address: f.to }, call_height: n.tip + 1 }; },
    walletCallObject: q => { const f = facts(q), s = owned(f.c.address).find(s => s.creation_id === q.creation_id); if (f.authority !== active()) throw new Error('active wallet address is not the contract authority at this height'); if (!s) throw new Error('spent'); n.calls.push(f.c.address); land(() => { n.slots = n.slots.filter(x => x !== s); put(f.to, s.value - 5800); }); return { transaction: { txid: q.expected_txid } }; } }; };
  const listen = who => new Promise(ok => { const h = api(who), s = createServer(async (q, r) => { let b = ''; for await (const x of q) b += x; const { method, params } = JSON.parse(b); let out; try { if (n.down) throw new Error('down'); out = { result: h[method.slice(9)](...params) }; } catch (e) { out = { error: { message: e.message } }; } r.end(JSON.stringify(out)); }); s.listen(0, '127.0.0.1', () => ok(s)); });
  const [a, b] = [await listen('user'), await listen('watcher')], url = s => `http://127.0.0.1:${s.address().port}`;
  return Object.assign(n, { url: url(a), watcherUrl: url(b), wallet, watcher, put, owned, close: () => { clearInterval(timer); for (const s of [a, b]) { s.closeAllConnections(); s.close(); } } });
}
