// Solvit watcher. Reads the bank's signed messages, matches them to sales and moves real NOID between contracts.
// Its key can only do two things: Lock -> Hold and Recheck -> buyer. It is never a destination.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { client } from './rpc.mjs';
import { buildSale } from './contracts.mjs';
import { serve } from './bank.mjs';
import { readSigned, matchPayment, decide } from './rules.mjs';

const FEE_ROOM = 100_000, RESEND_MS = 180_000; // two contract steps at their fee limit; wait before trying again

export async function startWatcher({ port = 4181, dir = 'data', bank = 'http://127.0.0.1:4180', node = 'http://127.0.0.1:9611', every = 4000, origins = ['http://localhost:4173'], log = console.log } = {}) {
  mkdirSync(dir, { recursive: true });
  const rpc = client(node), db = new DatabaseSync(`${dir}/watcher.db`);
  db.exec(`CREATE TABLE IF NOT EXISTS sales(code TEXT PRIMARY KEY, nonce INTEGER UNIQUE, ngn INTEGER, noid INTEGER, seller TEXT, buyer TEXT, payBy INTEGER, holdUntil INTEGER, recheckUntil INTEGER,
      contracts TEXT, paid_msg INTEGER, stage TEXT DEFAULT 'new', status TEXT, sent_lock INTEGER DEFAULT 0, sent_recheck INTEGER DEFAULT 0, empty_at INTEGER, created INTEGER, done INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY, code TEXT, ngn INTEGER, at INTEGER, result TEXT);
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, code TEXT, at INTEGER, text TEXT);
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)`);
  const get = async path => { const r = await fetch(bank + path, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`bank ${r.status}`); return r.json(); };
  const saved = k => db.prepare('SELECT v FROM settings WHERE k=?').get(k)?.v, save = (k, v) => db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k, String(v));
  const note = (code, text) => { db.prepare('INSERT INTO events(code,at,text) VALUES(?,?,?)').run(code, Date.now(), text); log(`${code}  ${text}`); };
  const me = (await rpc('walletActiveAddress')).address;
  const bankKey = async () => { let k = saved('bankKey'); if (!k) { k = (await get('/key')).publicKey; save('bankKey', k); } return k; }; // pinned on first use
  const sale = code => db.prepare('SELECT * FROM sales WHERE code=?').get(code);

  async function readBank() {
    const key = await bankKey();
    for (const raw of await get(`/messages?after=${saved('lastMsg') || 0}`)) {
      const m = readSigned(raw, key);
      if (!m || m.type !== 'payment') throw new Error('message with a bad signature, not used');
      const s = sale(m.code), result = matchPayment(m, s);
      db.exec('BEGIN');
      db.prepare('INSERT OR IGNORE INTO inbox VALUES(?,?,?,?,?)').run(m.id, m.code, m.ngn, m.at, result);
      if (result === 'match') db.prepare('UPDATE sales SET paid_msg=? WHERE code=?').run(m.id, m.code);
      save('lastMsg', m.id); db.exec('COMMIT');
      note(m.code, result === 'match' ? `Bank says ₦${m.ngn.toLocaleString('en-NG')} arrived. Code and amount match` : `Bank says ₦${m.ngn.toLocaleString('en-NG')} arrived. Not used: ${result}`);
    }
  }
  // Largest deposit in a contract. Reads every page, so a flood of tiny deposits cannot hide the real one.
  async function biggest(c) {
    let best, from = 0;
    do { const page = await rpc('getObjectInstances', c.opening_hex, from, 64); for (const x of page.slots) if (!best || BigInt(x.value) > BigInt(best.value)) best = x; from = page.next_slot; } while (from != null);
    return best;
  }
  const settled = async code => { const nonce = randomUUID(), r = readSigned(await get(`/ledger?code=${code}&nonce=${nonce}`), await bankKey()); if (r?.type !== 'ledger' || r.nonce !== nonce || r.code !== code) throw new Error('bank ledger answer not valid'); return r.ngn; };
  async function close(c, slot) {
    const req = { opening_hex: c.opening_hex, slot_index: slot.slot_index, creation_id: slot.creation_id, terminal: true, payout: null, fee_micronoid: 0 }, p = await rpc('previewObjectCall', req);
    if (p.recovery || p.authority !== me || p.payout.address !== c.claim_recipient) throw new Error('preview does not match the contract');
    return (await rpc('walletCallObject', { ...req, expected_txid: p.txid, expected_authority: me, expected_recovery: false, expected_call_height: p.call_height })).transaction.txid;
  }
  async function tend(s) {
    const c = JSON.parse(s.contracts), live = {};
    // Ignore anything clearly smaller than the sale (fees take a little on the way), so dust cannot confuse us.
    for (const k of ['lock', 'hold', 'recheck']) { const x = await biggest(c[k]); if (x && Number(x.value) >= (k === 'lock' ? s.noid : s.noid - FEE_ROOM)) live[k] = x; }
    const tip = (await rpc('getContractProtocol')).tip_height, at = ['recheck', 'hold', 'lock'].find(k => live[k]);
    const set = (k, v) => db.prepare(`UPDATE sales SET ${k}=? WHERE code=?`).run(v, s.code);
    const finish = end => { set('done', 1); set('status', end); note(s.code, `Finished: ${end}`); };
    if (!at) {
      if (s.stage === 'new') { if (tip >= s.payBy) finish('never locked'); else set('status', 'waiting for the seller to lock NOID'); return; }
      if (s.empty_at == null) return void set('empty_at', tip); // look twice, in case a block landed while we were reading
      // Before a deadline only one side could have closed the contract, and after it only the other.
      return finish({ lock: s.empty_at >= s.payBy ? 'returned to seller' : 'moved on while the watcher was away', hold: s.empty_at >= s.holdUntil ? 'sold' : 'moved on while the watcher was away', recheck: s.empty_at < s.recheckUntil ? 'sold' : 'returned to seller' }[s.stage]);
    }
    if (s.empty_at != null) set('empty_at', null);
    if (at !== s.stage) { set('stage', at); note(s.code, { lock: 'NOID is locked', hold: 'Safety hold: the seller can freeze', recheck: 'Frozen: checking the account itself' }[at]); }
    const ledger = live.recheck ? await settled(s.code) : null;
    // Look at each contract on its own. Extra NOID sent to an old one must never stop the watcher paying the buyer.
    for (const k of ['recheck', 'hold', 'lock']) {
      if (!live[k]) continue;
      const act = decide({ sale: s, live: { [k]: { value: Number(live[k].value) } }, next: tip + 1, ledger });
      if (k === at) set('status', act);
      if ((act !== 'move to hold' && act !== 'pay buyer') || Date.now() - s['sent_' + k] < RESEND_MS) continue;
      const txid = await close(c[k], live[k]);
      set('sent_' + k, Date.now()); s['sent_' + k] = Date.now();
      note(s.code, `${k === 'recheck' ? 'Payment confirmed, paying the buyer' : 'Moving NOID into the safety hold'}, tx ${txid}`);
    }
  }
  let stop = false, health = {};
  const loop = (async () => { while (!stop) {
    try { await readBank(); health.bank = Date.now(); } catch (e) { if (health.err !== e.message) log('bank problem:', health.err = e.message); }
    for (const s of db.prepare('SELECT * FROM sales WHERE done=0').all()) try { await tend(sale(s.code)); health.node = Date.now(); } catch (e) { log(`${s.code}  will retry: ${e.message}`); }
    await new Promise(r => setTimeout(r, every));
  } })();

  const view = s => s && { ...s, contracts: Object.fromEntries(Object.entries(JSON.parse(s.contracts)).map(([k, c]) => [k, { address: c.address, opening_hex: c.opening_hex }])), events: db.prepare('SELECT at,text FROM events WHERE code=? ORDER BY id').all(s.code) };
  const web = await serve({
    'GET /info': async () => ({ watcher: me, tip: (await rpc('getContractProtocol')).tip_height, bank: health.bank || null }),
    'GET /sales': () => db.prepare('SELECT * FROM sales ORDER BY nonce DESC LIMIT 100').all().map(view),
    'GET /sale': q => { const s = view(sale(String(q.get('code')))); if (!s) throw [404, 'No such sale']; return s; },
    'GET /inbox': () => db.prepare('SELECT * FROM inbox ORDER BY id DESC LIMIT 100').all(),
    'POST /sales': async (q, b) => {
      const n = k => { if (!Number.isSafeInteger(b[k]) || b[k] <= 0) throw [400, `${k} must be a positive whole number`]; return b[k]; };
      const t = { ngn: n('ngn'), noid: n('noid'), payBlocks: n('payBlocks'), holdBlocks: n('holdBlocks'), recheckBlocks: n('recheckBlocks') };
      if (t.noid < 200_000) throw [400, 'Lock at least 0.2 NOID'];
      if (t.payBlocks < 6 || t.holdBlocks < 4 || t.recheckBlocks < 6 || Math.max(t.payBlocks, t.holdBlocks, t.recheckBlocks) > 90_000) throw [400, 'Times are too short or too long'];
      const tip = (await rpc('getContractProtocol')).tip_height; if (!tip) throw [503, 'The watcher is still syncing'];
      const payBy = tip + t.payBlocks, holdUntil = payBy + t.holdBlocks, recheckUntil = holdUntil + t.recheckBlocks;
      const nonce = Math.max(Number(db.prepare('SELECT COALESCE(MAX(nonce),0) n FROM sales').get().n) + 1, 107), code = `S-${nonce}`;
      let c; try { c = await buildSale({ nonce, seller: String(b.seller), buyer: String(b.buyer), watcher: me, payBy, holdUntil, recheckUntil }, rpc); } catch (e) { throw [400, e.message]; }
      db.prepare('INSERT INTO sales(code,nonce,ngn,noid,seller,buyer,payBy,holdUntil,recheckUntil,contracts,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(code, nonce, t.ngn, t.noid, String(b.seller), String(b.buyer), payBy, holdUntil, recheckUntil, JSON.stringify(c), tip);
      note(code, 'Sale created'); return view(sale(code));
    },
  }, { port, origins });
  return { port: web.port, address: me, close: async () => { stop = true; await loop; await web.close(); db.close(); } };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const w = await startWatcher(); console.log(`Watcher ${w.address} on http://127.0.0.1:${w.port}`); }
