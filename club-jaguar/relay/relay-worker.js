// Relé de bundler para Club Jaguar (Cloudflare Worker). La llave de Pimlico vive como secreto, nunca en la página.
//   wrangler secret put PIMLICO_API_KEY      · KV namespace "RL" enlazado · var ALLOWED_ORIGINS="https://mocoa.eth.limo,https://gaboletto1.github.io"
const ENTRYPOINT = '0x0000000071727de22e5e9d8baf0edac6f37da032';
const METODOS = new Set(['eth_sendUserOperation', 'eth_estimateUserOperationGas', 'eth_getUserOperationReceipt', 'eth_getUserOperationByHash', 'eth_supportedEntryPoints', 'eth_chainId']);
const LIMITE_POR_HORA = 30; // userOps por cuenta (sender) y por IP

const cors = (origin, env) => {
  const ok = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
  return { 'access-control-allow-origin': ok ? origin : 'null', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
};
const json = (o, status, h) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...h } });

async function dentroDelLimite(env, clave) {
  const k = `rl:${clave}:${Math.floor(Date.now() / 3.6e6)}`;
  const n = Number((await env.RL.get(k)) || 0);
  if (n >= LIMITE_POR_HORA) return false;
  await env.RL.put(k, String(n + 1), { expirationTtl: 3700 });
  return true;
}

export default {
  async fetch(req, env) {
    const h = cors(req.headers.get('origin') || '', env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method !== 'POST') return json({ error: 'método no permitido' }, 405, h);
    if (h['access-control-allow-origin'] === 'null') return json({ error: 'origen no permitido' }, 403, h);
    let body; try { body = await req.json(); } catch { return json({ error: 'JSON inválido' }, 400, h); }
    if (!METODOS.has(body.method)) return json({ jsonrpc: '2.0', id: body.id ?? null, error: { code: -32601, message: 'método no permitido' } }, 200, h);
    if (body.method === 'eth_sendUserOperation' || body.method === 'eth_estimateUserOperationGas') {
      const [op, ep] = body.params || [];
      if (!op || String(ep).toLowerCase() !== ENTRYPOINT) return json({ jsonrpc: '2.0', id: body.id ?? null, error: { code: -32602, message: 'EntryPoint inválido' } }, 200, h);
      if (body.method === 'eth_sendUserOperation') {
        const ip = req.headers.get('cf-connecting-ip') || 'x';
        if (!(await dentroDelLimite(env, `s:${String(op.sender).toLowerCase()}`)) || !(await dentroDelLimite(env, `i:${ip}`)))
          return json({ jsonrpc: '2.0', id: body.id ?? null, error: { code: -32000, message: 'Demasiados intentos; vuelve a intentar más tarde' } }, 200, h);
      }
    }
    const r = await fetch(`https://api.pimlico.io/v2/137/rpc?apikey=${env.PIMLICO_API_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return new Response(await r.text(), { status: r.status, headers: { 'content-type': 'application/json', ...h } });
  },
};
