// Runs Solvit on this computer: Demo Bank, watcher, and the screens.
//   node app.mjs             real Parano1d nodes and real NOID from the test wallet, http://localhost:4190
//   node app.mjs --practice  a pretend node with fast blocks, no NOID, http://localhost:4191
// The test wallet plays both seller (address 0) and buyer (address 2). NOID moves only when a button is pressed on
// the page, except for the watcher's own two moves. Never use a wallet you care about here.
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { mkdirSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, extname, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { client } from './rpc.mjs'; import { verifySale, BLOCK_SECONDS } from './contracts.mjs'; import { startBank } from './bank.mjs'; import { startWatcher } from './watcher.mjs'; import { priceKeeper, livePrice } from './price.mjs';
const UI = fileURLToPath(new URL('../ui/', import.meta.url)), TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const MAX_NOID = 1, MIN_NOID = 0.2, RECHECK_MIN = 10, GIVE_UP = 300_000;

export async function startApp({ port = 4190, dir = fileURLToPath(new URL('./data', import.meta.url)), sellerNode = 'http://127.0.0.1:9601', watcherNode = 'http://127.0.0.1:9611', practice = false, blockSeconds = BLOCK_SECONDS, every, pause = 3000, fetchPrice = livePrice, log = console.log } = {}) {
  const price = priceKeeper(fetchPrice, log);
  mkdirSync(dir, { recursive: true });
  const rpc = client(sellerNode), db = new DatabaseSync(join(dir, 'app.db')), sleep = ms => new Promise(r => setTimeout(r, ms));
  // What we asked the wallet to do. Kept on disk so a restart can never lock the same sale twice.
  db.exec('CREATE TABLE IF NOT EXISTS jobs(code TEXT, action TEXT, state TEXT, at INTEGER, tx TEXT, error TEXT, PRIMARY KEY(code,action))');
  db.exec("UPDATE jobs SET state='unsure' WHERE state='working'");
  const job = (code, action) => db.prepare('SELECT * FROM jobs WHERE code=? AND action=?').get(code, action), setJob = (code, action, state, x = {}) => db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?,?)').run(code, action, state, Date.now(), x.tx ?? null, x.error ?? null);
  const addresses = (await rpc('walletListAddresses')).sort((a, b) => a.key_index - b.key_index).map(a => a.address), seller = addresses[0], buyer = addresses[2];
  if (!buyer) throw new Error('The test wallet needs three addresses. Run: parano1d-cli address --new (twice)');
  const bank = await startBank({ port: 0, dir }), watcher = await startWatcher({ port: 0, dir, bank: `http://127.0.0.1:${bank.port}`, node: watcherNode, ...(every ? { every } : {}), log });
  const ask = async (p, path, body) => { const r = await fetch(`http://127.0.0.1:${p}${path}`, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw [r.status, j.error]; return j; };
  const B = (path, b) => ask(bank.port, path, b), W = (path, b) => ask(watcher.port, path, b);

  // The node spends from one address at a time and refuses to switch while a payment is pending, so jobs take turns.
  let line = Promise.resolve();
  const turn = f => { const p = line.then(f); line = p.catch(() => {}); return p; };
  const use = async i => { for (let n = 0; ; n++) try { return await rpc('walletSetActiveAddress', i); } catch (e) { if (n >= 100 || !/pending/.test(e.message)) throw e; await sleep(pause); } };
  function start(code, action, f) {
    setJob(code, action, 'working');
    turn(f).then(tx => { setJob(code, action, 'sent', { tx }); log(`${code}  You: ${action}, tx ${tx}`); }, e => {
      // No clear answer means it might have been sent. Never treat that as safe to repeat.
      const unsure = e.sending && !e.refused; log(`${code}  ${action} ${unsure ? 'unsure' : 'failed'}: ${e.message}`); setJob(code, action, unsure ? 'unsure' : 'failed', { error: plain(e.message) }); });
  }
  const plain = m => /insufficient|not enough|balance/i.test(m) ? 'The test wallet doesn’t have enough NOID.' : /pending/.test(m) ? 'The wallet was busy for too long. Try again.' : /Too late/.test(m) ? m : 'The node refused. Nothing was sent. Try again.';
  const send = p => p.catch(e => { e.sending = true; throw e; });
  const lock = s => async () => {
    await use(0);
    const { tip_height } = await rpc('getContractProtocol'); if (tip_height + 5 > s.payBy) throw new Error('Too late to lock this sale. Start a new one.');
    if ((await rpc('getObjectInstances', s.contracts.lock.opening_hex, 0, 1)).slots.length) throw new Error('already locked');
    return (await send(rpc('walletFundObject', s.contracts.lock.opening_hex, s.noid, 0, seller))).txid;
  };
  const spend = (s, k, who, to) => async () => {
    await use(who === seller ? 0 : 2);
    let best, from = 0; do { const page = await rpc('getObjectInstances', s.contracts[k].opening_hex, from, 64); for (const x of page.slots) if (!best || BigInt(x.value) > BigInt(best.value)) best = x; from = page.next_slot; } while (from != null);
    if (!best) throw new Error('nothing there');
    const req = { opening_hex: s.contracts[k].opening_hex, slot_index: best.slot_index, creation_id: best.creation_id, terminal: true, payout: null, fee_micronoid: 0 }, p = await rpc('previewObjectCall', req);
    if (p.authority !== who || p.payout.address !== to) throw new Error('not allowed right now');
    return (await send(rpc('walletCallObject', { ...req, expected_txid: p.txid, expected_authority: who, expected_call_height: p.call_height }))).transaction.txid;
  };

  // One word for where a sale is, using the live block height.
  function place(s, next) {
    if (s.done) return { sold: 'done', 'returned to seller': 'back', 'never locked': 'void' }[s.status] || 'gone';
    if (s.stage === 'new') return 'draft';
    if (s.stage === 'lock') return next >= s.payBy ? 'take' : s.paid_msg ? 'moving' : 'wait';
    if (s.stage === 'hold') return next >= s.holdUntil ? 'collect' : 'hold';
    return next >= s.recheckUntil ? 'take' : 'recheck';
  }
  const NEXT = { draft: 'lock', hold: 'freeze', collect: 'collect', take: 'take' };
  let seen = { tip: 0, at: 0 };
  async function state() {
    const [now, sales, inbox, activity, proto, bal] = await Promise.all([price(), W('/sales'), W('/inbox'), B('/activity'), rpc('getContractProtocol'), Promise.all([seller, buyer].map(a => rpc('getSlotsByOwner', a)))]);
    if (proto.tip_height !== seen.tip) seen = { tip: proto.tip_height, at: Date.now() };
    const next = seen.tip + 1, when = h => seen.at + (h - next) * blockSeconds * 1000, result = new Map(inbox.map(m => [m.id, m.result])), truth = new Map(activity.map(m => [m.id, m]));
    const trades = sales.map(s => {
      const at = place(s, next), j = NEXT[at] && job(s.code, NEXT[at]), until = { wait: s.payBy, hold: s.holdUntil, recheck: s.recheckUntil }[at], len = { hold: s.holdUntil - s.payBy, recheck: s.recheckUntil - s.payBy }[at] || Math.max(1, s.payBy - s.created);
      const paidFor = activity.some(m => m.real && m.code === s.code && m.ngn === s.ngn);
      return { id: s.code, noid: s.noid / 1e6, ngn: s.ngn, buyer: s.buyer, s: at, end: until ? when(until) : 0, dur: len * blockSeconds * 1000, fake: !!s.paid_msg && !truth.get(s.paid_msg)?.real && !paidFor, froze: s.stage === 'recheck',
        busy: j && ['working', 'sent', 'unsure'].includes(j.state) && (j.state !== 'sent' || at === 'draft' || Date.now() - j.at < GIVE_UP) ? j.state : '', error: j?.state === 'failed' ? j.error : '',
        events: [...s.events, ...db.prepare("SELECT at,action,tx FROM jobs WHERE code=? AND state='sent'").all(s.code).map(x => ({ at: x.at, text: `You ${{ lock: 'locked the NOID', freeze: 'froze the sale', collect: 'collected as the buyer', take: 'took the NOID back' }[x.action]}, tx ${x.tx}` }))].sort((a, b) => a.at - b.at) };
    }).filter(t => t.s !== 'void');
    const byCode = new Map(trades.map(t => [t.id, t]));
    const logs = activity.map(m => { const r = result.get(m.id), t = byCode.get(m.code); return { id: m.id, code: m.code, amt: m.ngn, at: m.at, real: m.real, seen: !r ? null : r === 'match' || (r === 'already paid' && m.real && t?.froze && m.ngn === t.ngn) ? 'ok' : r === 'wrong amount' ? 'amount' : 'closed' }; });
    const sum = l => (l.slots ?? l).reduce((a, x) => a + Number(x.value), 0) / 1e6;
    return { at: Date.now(), price: now, trades, log: logs, me: { seller, buyer, sellerNoid: sum(bal[0]), buyerNoid: sum(bal[1]) }, tip: seen.tip, practice, limits: { min: MIN_NOID, max: MAX_NOID }, recheckMin: RECHECK_MIN };
  }
  const blocks = (v, lo, hi) => { const m = Number(v); if (!Number.isFinite(m) || m < lo || m > hi) throw [400, 'Choose one of the listed times']; return Math.round(m * 60 / BLOCK_SECONDS); };
  const api = {
    'GET /api/state': state,
    'POST /api/sales': async b => {
      const micro = Math.round(Number(b.noid) * 1e6); if (!(micro >= MIN_NOID * 1e6 && micro <= MAX_NOID * 1e6)) throw [400, `Sell between ${MIN_NOID} and ${MAX_NOID} NOID in this demo.`];
      if (!Number.isSafeInteger(Number(b.ngn)) || Number(b.ngn) <= 0) throw [400, 'The naira amount must be a whole number.'];
      const p = await price(), fair = p && Math.round(micro / 1e6 * p.ngn); // the page fills this in; refuse it if the price has moved since
      if (p && Math.abs(Number(b.ngn) - fair) > Math.max(1, fair * 0.03)) throw [409, `The price moved. ${micro / 1e6} NOID is now ₦${fair.toLocaleString('en-NG')}. Check it and try again.`];
      const s = await W('/sales', { seller, buyer, ngn: Number(b.ngn), noid: micro, payBlocks: blocks(b.pay, 5, 120), holdBlocks: blocks(b.hold, 3, 60), recheckBlocks: blocks(RECHECK_MIN, 1, 60) });
      // Our own node rebuilds the contracts from the terms. NOID is locked only if the addresses are identical.
      if (!(await verifySale({ nonce: s.nonce, seller, buyer, watcher: watcher.address, payBy: s.payBy, holdUntil: s.holdUntil, recheckUntil: s.recheckUntil }, s.contracts.lock.address, rpc))) throw [500, 'The contract didn’t match your terms, so nothing was locked.'];
      start(s.code, 'lock', lock(s)); return { code: s.code };
    },
    'POST /api/act': async b => {
      const s = await W('/sale?code=' + encodeURIComponent(b.code)), at = place(s, (await rpc('getContractProtocol')).tip_height + 1), action = NEXT[at];
      if (!action || action !== b.action) throw [409, 'This sale has already moved on.'];
      const j = job(s.code, action); if (j && (j.state === 'working' || (action === 'lock' ? j.state !== 'failed' : j.state !== 'failed' && Date.now() - j.at < GIVE_UP))) throw [409, 'Already sent. Waiting for the next block.'];
      start(s.code, action, { lock: () => lock(s), freeze: () => spend(s, 'hold', seller, s.contracts.recheck.address), collect: () => spend(s, 'hold', buyer, buyer), take: () => spend(s, s.stage, seller, seller) }[action]()); return { ok: true };
    },
    'POST /api/pay': b => B('/pay', { code: b.code, ngn: b.ngn }), 'POST /api/fake': b => B('/fake', { code: b.code, ngn: b.ngn }),
  };
  const server = createServer(async (req, res) => {
    const send = (c, body, type = 'application/json') => { res.writeHead(c, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
    try {
      // This page can spend NOID, so answer only to this computer's own address and this exact page.
      const here = [`localhost:${server.address().port}`, `127.0.0.1:${server.address().port}`]; if (!here.includes(req.headers.host)) return send(403, { error: 'Open this on localhost' });
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = api[`${req.method} ${path}`];
      if (f) { let b = {};
        if (req.method === 'POST') { if (req.headers.origin !== 'http://' + req.headers.host) return send(403, { error: 'Not allowed' }); if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'Send JSON' });
          let t = ''; for await (const c of req) { t += c; if (t.length > 5000) return send(413, { error: 'Too large' }); } try { b = JSON.parse(t) || {}; } catch { return send(400, { error: 'Invalid JSON' }); } }
        return send(200, await f(b)); }
      if (req.method !== 'GET' || path.startsWith('/api/')) return send(404, { error: 'Not found' });
      if (path === '/mode.js') return send(200, `const LIVE=true,PRACTICE=${practice};\n`, TYPES['.js']);
      const file = resolve(UI, '.' + (path === '/' ? '/index.html' : path)); if (!file.startsWith(resolve(UI) + sep) || !TYPES[extname(file)]) return send(404, { error: 'Not found' });
      send(200, await readFile(file).catch(() => { throw [404, 'Not found']; }), TYPES[extname(file)]);
    } catch (e) { if (Array.isArray(e)) return send(e[0], { error: e[1] }); log('problem:', e.message); send(503, { error: 'Can’t reach the Parano1d node. Is it running?' }); }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  return { port: server.address().port, close: async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await line; await watcher.close(); await bank.close(); db.close(); } };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const practice = process.argv.includes('--practice'); let more = {};
  if (practice) { const { startFakeNode } = await import('./fake-node.mjs'), n = await startFakeNode({ blockMs: 5000 }); more = { practice, port: 4191, dir: mkdtempSync(join(tmpdir(), 'solvit-practice-')), sellerNode: n.url, watcherNode: n.watcherUrl, every: 1500, pause: 500, blockSeconds: 5 }; }
  const a = await startApp(more); console.log(`Solvit (${practice ? 'practice, no NOID' : 'REAL NOID from the test wallet'}) on http://localhost:${a.port}/app.html`);
}
