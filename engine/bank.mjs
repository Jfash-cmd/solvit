// Demo Bank: a SIMULATED bank. No real naira moves. It keeps one seller account and sends signed payment messages.
// It can lie on purpose (/fake) and take money back (/reverse), so Solvit's safety hold can be shown working.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function startBank({ port = 4180, dir = 'data', origins = ['http://localhost:4173'] } = {}) {
  mkdirSync(dir, { recursive: true });
  const keyFile = `${dir}/bank-key.pem`;
  if (!existsSync(keyFile)) writeFileSync(keyFile, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const key = createPrivateKey(readFileSync(keyFile)), publicKey = createPublicKey(key).export({ type: 'spki', format: 'pem' });
  const db = new DatabaseSync(`${dir}/bank.db`);
  db.exec(`CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, code TEXT NOT NULL, ngn INTEGER NOT NULL, at INTEGER NOT NULL, reversed INTEGER NOT NULL DEFAULT 0);
           CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, body TEXT NOT NULL, sig TEXT NOT NULL, payment INTEGER)`);
  const signed = body => { const text = JSON.stringify(body); return { body: text, sig: sign(null, Buffer.from(text), key).toString('base64') }; };
  const announce = (code, ngn, payment = null) => { // what the watcher hears, true or not
    const id = Number(db.prepare('SELECT COALESCE(MAX(id),0)+1 n FROM messages').get().n), m = signed({ type: 'payment', id, code, ngn, at: Date.now() });
    db.prepare('INSERT INTO messages VALUES(?,?,?,?)').run(id, m.body, m.sig, payment); return id; };
  const input = b => { const code = String(b.code || '').trim().toUpperCase(), ngn = Number(b.ngn);
    if (!/^S-\d{1,12}$/.test(code)) throw [400, 'Trade code must look like S-107']; if (!Number.isSafeInteger(ngn) || ngn <= 0) throw [400, 'Amount must be a whole number of naira']; return [code, ngn]; };
  const routes = {
    'GET /key': () => ({ publicKey }),
    'GET /account': () => ({ simulated: true, balance: Number(db.prepare('SELECT COALESCE(SUM(ngn),0) n FROM ledger WHERE reversed=0').get().n), payments: db.prepare('SELECT * FROM ledger ORDER BY id DESC LIMIT 100').all() }),
    'GET /messages': q => db.prepare('SELECT body,sig FROM messages WHERE id>? ORDER BY id LIMIT 100').all(Number(q.get('after')) || 0),
    // For the Demo Bank screen only: shows which messages were lies. The watcher never reads this.
    'GET /activity': () => db.prepare('SELECT m.id, m.body, l.id payment, l.reversed FROM messages m LEFT JOIN ledger l ON l.id=m.payment ORDER BY m.id DESC LIMIT 100').all().map(m => ({ id: m.id, ...JSON.parse(m.body), real: m.payment != null && !m.reversed })),
    // The second check asks this instead: is the money in the account right now?
    'GET /ledger': q => { const code = String(q.get('code')); return signed({ type: 'ledger', code, nonce: String(q.get('nonce')), ngn: db.prepare('SELECT ngn FROM ledger WHERE code=? AND reversed=0').all(code).map(r => r.ngn), at: Date.now() }); },
    'POST /pay': (q, b) => { const [code, ngn] = input(b); const r = db.prepare('INSERT INTO ledger(code,ngn,at) VALUES(?,?,?)').run(code, ngn, Date.now()); return { payment: Number(r.lastInsertRowid), message: announce(code, ngn, Number(r.lastInsertRowid)) }; },
    'POST /fake': (q, b) => ({ message: announce(...input(b)), note: 'No naira arrived' }),
    'POST /reverse': (q, b) => { const r = db.prepare('UPDATE ledger SET reversed=1 WHERE id=? AND reversed=0').run(Number(b.payment) || 0); if (!r.changes) throw [404, 'No such payment']; return { reversed: true }; },
  };
  return serve(routes, { port, origins, onClose: () => db.close() });
}

// Small local JSON server shared by the bank and the watcher. Listens on this computer only.
export function serve(routes, { port, origins, onClose }) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), origin = req.headers.origin;
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...(origins.includes(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', vary: 'origin' } : {}) }); res.end(JSON.stringify(body)); };
    try {
      if (origin && !origins.includes(origin)) return send(403, { error: 'Origin not allowed' });
      if (req.method === 'OPTIONS') return send(200, {});
      const f = routes[`${req.method} ${url.pathname}`]; if (!f) return send(404, { error: 'Not found' });
      let body = {};
      if (req.method === 'POST') { // requiring JSON stops other web pages from posting here silently
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'Send JSON' });
        let text = ''; for await (const c of req) { text += c; if (text.length > 10_000) return send(413, { error: 'Too large' }); }
        try { body = JSON.parse(text); } catch { return send(400, { error: 'Invalid JSON' }); }
      }
      send(200, await f(url.searchParams, body || {}));
    } catch (e) { Array.isArray(e) ? send(e[0], { error: e[1] }) : (console.error(e.message), send(500, { error: 'Something went wrong' })); }
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok({ port: server.address().port, close: () => new Promise(r => { server.closeAllConnections(); server.close(() => { onClose?.(); r(); }); }) })); });
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const b = await startBank(); console.log(`Demo Bank (simulated) on http://127.0.0.1:${b.port}`); }
