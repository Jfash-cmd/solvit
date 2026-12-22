// Thin JSON-RPC client for a local Parano1d node.
export const NODE = process.env.NOID_RPC || 'http://127.0.0.1:9601';
export const client = node => async (method, ...params) => {
  const res = await fetch(node, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'paranoid_' + method, params }, (k, v) => typeof v === 'bigint' ? JSON.rawJSON(v.toString()) : v),
  });
  // creation_id and amounts are u64: keep values above 2^53 exact.
  const body = JSON.parse(await res.text(), (k, v, c) => typeof v === 'number' && !Number.isSafeInteger(v) && /^\d+$/.test(c.source) ? BigInt(c.source) : v);
  if (body.error) throw Object.assign(new Error(`${method}: ${body.error.message}${body.error.data ? ' ' + JSON.stringify(body.error.data) : ''}`), { refused: true });
  return body.result;
};
export const rpc = client(NODE);
