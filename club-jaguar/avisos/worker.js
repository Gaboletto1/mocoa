// Club Jaguar — avisos de anuncios nuevos por notificación push (Cloudflare Worker).
// Cada 5 minutos lee el Marketplace; si hay anuncios o búsquedas nuevas, avisa a los Clubbers suscritos.
// Push SIN contenido cifrado: solo firma VAPID. El service worker pide el texto a GET /novedades.
import { Interface } from 'ethers';

const I = new Interface([
  'function listingCount() view returns (uint256)',
  'function requestCount() view returns (uint256)',
  'function listings(uint256) view returns (address seller,uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,bool requiresWarning,bool active,uint256 stock,string metadataURI)',
  'function getRequest(uint256) view returns ((address buyer,uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,uint256 feeArbitrationBPS,uint256 deliverySeconds,uint256 expiresAt,uint256 deposit,uint8 status,address seller,uint256 purchaseId,string metadataURI))',
]);
const HOSTS_PUSH = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com'];
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...h } });
const cors = (env) => ({ 'access-control-allow-origin': env.ORIGEN, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' });
const hash = async (s) => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
const leerMeta = (u) => { try { const b = u.split(',')[1]; return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))); } catch { return {}; } };

function endpointValido(env, e) {
  try { const u = new URL(e); if (env.PERMITIR_LOCAL === '1' && u.hostname === 'localhost') return true;
    return u.protocol === 'https:' && e.length < 1000 && HOSTS_PUSH.some((h) => u.hostname === h || u.hostname.endsWith('.' + h)); } catch { return false; }
}

async function rpc(env, to, data) {
  const urls = String(env.RPC_URLS).split(',');
  let err;
  for (const u of urls) {
    try {
      const r = await fetch(u.trim(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
      const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
    } catch (e) { err = e; }
  }
  throw err;
}
const llamar = async (env, f, args = []) => I.decodeFunctionResult(f, await rpc(env, env.MARKET, I.encodeFunctionData(f, args)));

// Firma VAPID (JWT ES256) para el origen del servicio push.
async function cabeceraVapid(env, endpoint) {
  const pub = unb64u(env.VAPID_PUBLIC); // 65 bytes: 04 || X || Y
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVATE }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const cuerpo = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.ORIGEN });
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(cuerpo)));
  return `vapid t=${cuerpo}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

async function avisar(env) {
  let cursor, enviados = 0, borrados = 0;
  do {
    const pag = await env.SUBS.list({ prefix: 'sub:', cursor });
    for (const k of pag.keys) {
      const sub = JSON.parse(await env.SUBS.get(k.name) || 'null'); if (!sub) continue;
      try {
        const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: await cabeceraVapid(env, sub.endpoint), TTL: '86400', Urgency: 'normal', 'Content-Length': '0' } });
        if (r.status === 404 || r.status === 410) { await env.SUBS.delete(k.name); borrados++; } else if (r.ok) enviados++;
      } catch { /* se reintenta en el próximo aviso */ }
    }
    cursor = pag.list_complete ? undefined : pag.cursor;
  } while (cursor);
  return { enviados, borrados };
}

async function revisar(env) {
  const [nl] = await llamar(env, 'listingCount'), [nr] = await llamar(env, 'requestCount');
  const L = Number(nl), R = Number(nr), prev = JSON.parse(await env.SUBS.get('estado') || 'null');
  if (!prev) { await env.SUBS.put('estado', JSON.stringify({ l: L, r: R })); return { base: true, l: L, r: R }; } // primera lectura: solo fija la base
  if (L <= prev.l && R <= prev.r) return { nuevos: 0 };
  const titulos = [], busq = []; let nL = 0, nR = 0; // solo cuentan los activos/abiertos; se miran hasta 30 por tipo
  for (let id = prev.l; id < L && id < prev.l + 30; id++) { const l = await llamar(env, 'listings', [id]); if (l.active) { nL++; if (titulos.length < 3) titulos.push(leerMeta(l.metadataURI).titulo || 'Anuncio nuevo'); } }
  for (let id = prev.r; id < R && id < prev.r + 30; id++) { const [r] = await llamar(env, 'getRequest', [id]); if (Number(r.status) === 0) { nR++; if (busq.length < 3) busq.push(leerMeta(r.metadataURI).titulo || 'Búsqueda nueva'); } }
  if (!nL && !nR) { await env.SUBS.put('estado', JSON.stringify({ l: L, r: R })); return { nuevos: 0, inactivos: true }; }
  const partes = [];
  if (nL) partes.push(`🛍️ ${nL === 1 ? 'Nuevo' : nL + ' nuevos'}: ${titulos.join(', ')}${nL > titulos.length ? ' y más' : ''}`);
  if (nR) partes.push(`🔎 Se busca: ${busq.join(', ')}${nR > busq.length ? ' y más' : ''}`);
  await env.SUBS.put('texto', JSON.stringify({ texto: partes.join(' · '), ts: Date.now() }));
  await env.SUBS.put('estado', JSON.stringify({ l: L, r: R }));
  return { nuevos: nL + nR, ...(await avisar(env)) };
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), h = cors(env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (u.pathname === '/novedades' && req.method === 'GET') {
      const t = JSON.parse(await env.SUBS.get('texto') || 'null');
      return json(t || { texto: 'Hay novedades en el Marketplace.', ts: 0 }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    }
    if (req.method !== 'POST' || !['/suscribir', '/baja'].includes(u.pathname)) return json({ error: 'no' }, 404, h);
    if (req.headers.get('origin') !== env.ORIGEN) return json({ error: 'origen' }, 403, h);
    const txt = await req.text(); if (txt.length > 4000) return json({ error: 'grande' }, 413, h);
    let b; try { b = JSON.parse(txt); } catch { return json({ error: 'json' }, 400, h); }
    if (!b || typeof b.endpoint !== 'string' || !endpointValido(env, b.endpoint)) return json({ error: 'endpoint' }, 400, h);
    const k = 'sub:' + await hash(b.endpoint);
    if (u.pathname === '/baja') { await env.SUBS.delete(k); return json({ ok: true }, 200, h); }
    await env.SUBS.put(k, JSON.stringify({ endpoint: b.endpoint, ts: Date.now() }));
    return json({ ok: true }, 200, h);
  },
  async scheduled(_e, env, ctx) { ctx.waitUntil(revisar(env).then((r) => console.log(JSON.stringify(r))).catch((e) => console.log('error ' + e.message))); },
};
