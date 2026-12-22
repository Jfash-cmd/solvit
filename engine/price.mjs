// What one NOID is worth in naira right now: the last SafeTrade NOID/USDT price, times the USDT price in naira.
// SafeTrade's price comes from Noidium's free public API. No key, and nothing about the user is sent.
const NOID = 'https://api.noidium.com/v1/noid-price?days=1', NGN = 'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=ngn', NGN_BACKUP = 'https://open.er-api.com/v6/latest/USD';
const json = async url => { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`price source ${r.status}`); return r.json(); };
const good = (n, lo, hi) => { if (!(typeof n === 'number' && n > lo && n < hi)) throw new Error('price source gave a strange number'); return n; };

export async function livePrice(get = json, now = Date.now()) {
  const [a, rate] = await Promise.all([get(NOID), get(NGN).then(d => good(d.tether?.ngn, 100, 100_000)).catch(async () => good((await get(NGN_BACKUP)).rates?.NGN, 100, 100_000))]);
  const p = a.latest || {}; if (p.stale !== false || now - p.ts * 1000 > 30 * 60_000) throw new Error('the NOID price is out of date');
  const usd = good(p.price_usd, 0, 10_000); return { ngn: usd * rate, usd, rate, at: p.ts * 1000 };
}
// Asks at most once a minute. If a source fails, the last price is used for up to 10 minutes, then there is none.
export function priceKeeper(fetchPrice = livePrice, log = () => {}) {
  let last = null, got = 0, tried = 0, busy = null;
  return async () => {
    if (!busy && Date.now() - tried > 60_000) { tried = Date.now(); busy = fetchPrice().then(p => { last = p; got = Date.now(); }, e => log('price:', e.message)).finally(() => { busy = null; }); }
    if (busy && !last) await busy; // later refreshes happen in the background
    return last && Date.now() - got < 10 * 60_000 ? last : null;
  };
}
