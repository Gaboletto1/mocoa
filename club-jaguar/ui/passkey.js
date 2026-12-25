// Cliente de passkey (WebAuthn) para SmartAccount v3. Módulo ES, sin dependencias: recibe el AbiCoder de ethers.
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (u8) => '0x' + [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
const big = (u8) => BigInt(hex(u8));

// SPKI de P-256: los últimos 64 bytes son X||Y.
export function pubFromSpki(spki) { const u = new Uint8Array(spki); return { qx: big(u.slice(-64, -32)), qy: big(u.slice(-32)) }; }

// ECDSA DER -> r,s
export function derToRS(der) {
  const u = new Uint8Array(der); let i = 2; if (u[1] & 0x80) i += u[1] & 0x7f;
  const rl = u[i + 1]; const r = u.slice(i + 2, i + 2 + rl); i += 2 + rl;
  const sl = u[i + 1]; const s = u.slice(i + 2, i + 2 + sl);
  return { r: big(r), s: big(s) };
}

// Codificación que espera WebAuthnLib.verify: abi.encode(Assertion(authData, cdj, chIdx, tyIdx, r, s))
export function encodeAssertion(AbiCoder, { authData, cdj, r, s }) {
  const chIdx = cdj.indexOf('"challenge":"'), tyIdx = cdj.indexOf('"type":"webauthn.get"');
  if (chIdx < 0 || tyIdx < 0) throw new Error('clientDataJSON inesperado');
  return AbiCoder.defaultAbiCoder().encode(['tuple(bytes,string,uint256,uint256,uint256,uint256)'], [[authData, cdj, chIdx, tyIdx, r, s]]);
}

export async function crearPasskey(nombre, rpId) {
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'Club Jaguar', id: rpId }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: nombre, displayName: nombre },
    challenge: crypto.getRandomValues(new Uint8Array(32)), pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, attestation: 'none' } });
  const { qx, qy } = pubFromSpki(cred.response.getPublicKey());
  return { credentialId: b64u(cred.rawId), qx, qy };
}

// Firma el userOpHash (bytes32 hex) con la passkey; devuelve la firma lista para el UserOp.
export async function firmar(AbiCoder, credentialId, userOpHashHex, rpId) {
  const a = await navigator.credentials.get({ publicKey: { rpId, challenge: Uint8Array.from(userOpHashHex.slice(2).match(/../g).map((h) => parseInt(h, 16))),
    allowCredentials: credentialId ? [{ type: 'public-key', id: unb64u(credentialId) }] : [], userVerification: 'required' } });
  const { r, s } = derToRS(a.response.signature);
  return encodeAssertion(AbiCoder, { authData: new Uint8Array(a.response.authenticatorData), cdj: new TextDecoder().decode(a.response.clientDataJSON), r, s });
}
export const _util = { b64u, unb64u, hex };

// ── Llave local: respaldo para teléfonos sin gestor de llaves de acceso ──────────────────────────────────────────────────
// Genera una llave P-256 en el navegador, la guarda CIFRADA con una clave que escribe la persona (PBKDF2 + AES-GCM) y firma con el mismo
// formato de aserción WebAuthn que ya verifica WebAuthnLib (banderas UP|UV, tipo, reto y firma P-256): no cambia ningún contrato.
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
const abrirDB = () => new Promise((ok, no) => { const q = indexedDB.open('mocoa-llaves', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const dbSet = async (k, v) => { const db = await abrirDB(); return new Promise((ok, no) => { const t = db.transaction('k', 'readwrite'); t.objectStore('k').put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); };
const dbGet = async (k) => { const db = await abrirDB(); return new Promise((ok, no) => { const q = db.transaction('k').objectStore('k').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
const claveDe = async (clave, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 300000, hash: 'SHA-256' },
  await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const abiertas = new Map(); // credentialId -> CryptoKey (no exportable), solo en memoria durante la sesión

export function llaveLocalSoportada() { return !!(globalThis.crypto && crypto.subtle && globalThis.indexedDB); }
export const llaveLocalAbierta = (id) => abiertas.has(id);

export async function crearLlaveLocal(clave) {
  if (!clave || clave.length < 8) throw new Error('La clave debe tener al menos 8 caracteres');
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)); // 04 || X || Y
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const salt = rand(16), iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await claveDe(clave, salt), pkcs8);
  const credentialId = b64u(rand(16));
  await dbSet(credentialId, { salt, iv, ct });
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* el navegador decide */ }
  abiertas.set(credentialId, await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']));
  return { credentialId, qx: big(raw.slice(1, 33)), qy: big(raw.slice(33, 65)) };
}

export async function desbloquearLlaveLocal(credentialId, clave) {
  const g = await dbGet(credentialId); if (!g) throw new Error('Esta llave no está en este navegador. Si cambiaste de teléfono o borraste los datos, usa "Recuperar mi cuenta".');
  let pkcs8; try { pkcs8 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: g.iv }, await claveDe(clave, g.salt), g.ct); } catch { throw new Error('Clave incorrecta'); }
  abiertas.set(credentialId, await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']));
}

// Aserción con la misma forma que produce un autenticador real. WebCrypto firma P1363 (r||s), sin DER.
export async function asercionLocal(llave, challengeBytes, rpId, origin) {
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
  const authData = new Uint8Array(37); authData.set(rpHash, 0); authData[32] = 0x05; // UP | UV
  const cdj = JSON.stringify({ type: 'webauthn.get', challenge: b64u(challengeBytes), origin, crossOrigin: false });
  const cdjHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cdj)));
  const msg = new Uint8Array(authData.length + 32); msg.set(authData, 0); msg.set(cdjHash, authData.length);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, llave, msg));
  return { authData, cdj, r: big(sig.slice(0, 32)), s: big(sig.slice(32, 64)) };
}

export async function firmarLocal(AbiCoder, credentialId, userOpHashHex, rpId, origin) {
  const llave = abiertas.get(credentialId); if (!llave) throw new Error('LLAVE_BLOQUEADA');
  const a = await asercionLocal(llave, Uint8Array.from(userOpHashHex.slice(2).match(/../g).map((h) => parseInt(h, 16))), rpId, origin);
  return encodeAssertion(AbiCoder, a);
}

// ── Aritmética P-256: derivar la llave pública de una clave y recuperarla de una firma (sin dependencias) ──
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn, N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const BB = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const G = [0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n];
const md = (a, m = P) => ((a % m) + m) % m;
const pw = (b, e, m = P) => { let r = 1n; b = md(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
const iv = (a, m = P) => pw(a, m - 2n, m);
const sumP = (p, q) => { if (!p) return q; if (!q) return p; const [x1, y1] = p, [x2, y2] = q; let l;
  if (x1 === x2) { if (md(y1 + y2) === 0n) return null; l = md(3n * (x1 * x1 - 1n) * iv(2n * y1)); } else l = md((y2 - y1) * iv(x2 - x1));
  const x3 = md(l * l - x1 - x2); return [x3, md(l * (x1 - x3) - y1)]; };
const mulP = (k, p) => { let r = null, a = p; k = md(k, N); while (k > 0n) { if (k & 1n) r = sumP(r, a); a = sumP(a, a); k >>= 1n; } return r; };
const enCurva = (q) => q && md(q[1] * q[1]) === md(q[0] ** 3n - 3n * q[0] + BB);
// Las dos llaves públicas posibles que explican una firma ECDSA (r, s) sobre el resumen z.
export function candidatasDeFirma(r, s, z) {
  const out = [];
  for (const par of [0n, 1n]) {
    const x = r; let y = pw(md(x ** 3n - 3n * x + BB), (P + 1n) / 4n); if ((y & 1n) !== par) y = P - y;
    const R = [x, y]; if (!enCurva(R)) continue;
    const Q = mulP(iv(r, N), sumP(mulP(s, R), mulP(N - md(z, N), G)));
    if (enCurva(Q)) out.push(Q);
  }
  return out;
}
// Llave derivada de cédula + clave: la misma en cualquier navegador. PBKDF2 lento para encarecer los intentos a ciegas.
export async function derivarLlave(clave, cedula) {
  const ced = String(cedula || '').replace(/\D/g, ''); if (ced.length < 5) throw new Error('Escribe tu número de cédula');
  if (!clave || clave.length < 10 || /^\d+$/.test(clave)) throw new Error('La clave debe tener al menos 10 caracteres y no ser solo números. Una frase de 3 o 4 palabras sirve.');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('club-jaguar:v1:' + ced), iterations: 600000, hash: 'SHA-256' }, base, 512));
  const d = (big(bits) % (N - 1n)) + 1n, Q = mulP(d, G);
  return { d, qx: Q[0], qy: Q[1] };
}
const a32 = (n) => { const u = new Uint8Array(32); let v = n; for (let i = 31; i >= 0; i--) { u[i] = Number(v & 0xffn); v >>= 8n; } return u; };

// Crea o recupera la cuenta de clave: la deriva, la guarda cifrada en este navegador y la deja lista para firmar.
export async function entrarConClave(clave, cedula) {
  const { d, qx, qy } = await derivarLlave(clave, cedula);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(a32(qx)), y: b64u(a32(qy)), d: b64u(a32(d)), ext: true };
  const ext = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', ext);
  const credentialId = 'k-' + hex(a32(qx)).slice(2, 18);
  const salt = rand(16), iv2 = rand(12);
  await dbSet(credentialId, { salt, iv: iv2, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv2 }, await claveDe(clave, salt), pkcs8) });
  abiertas.set(credentialId, await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']));
  return { credentialId, qx, qy };
}

// Entrar con una passkey ya existente en este dispositivo o en tu cuenta de Google: dos firmas distinguen cuál es la llave pública.
export async function entrarConPasskey(rpId) {
  const pedir = async (id) => {
    const a = await navigator.credentials.get({ publicKey: { rpId, challenge: rand(32), allowCredentials: id ? [{ type: 'public-key', id }] : [], userVerification: 'required' } });
    const { r, s } = derToRS(a.response.signature);
    const cd = new Uint8Array(await crypto.subtle.digest('SHA-256', a.response.clientDataJSON)), ad = new Uint8Array(a.response.authenticatorData);
    const m = new Uint8Array(ad.length + 32); m.set(ad, 0); m.set(cd, ad.length);
    return { raw: new Uint8Array(a.rawId), cand: candidatasDeFirma(r, s, big(new Uint8Array(await crypto.subtle.digest('SHA-256', m)))) };
  };
  const A = await pedir(null), B = await pedir(A.raw);
  const k = (q) => q[0] + ':' + q[1], vistos = new Set(A.cand.map(k)), comun = B.cand.filter((q) => vistos.has(k(q)));
  if (comun.length !== 1) throw new Error('No se pudo identificar tu llave. Inténtalo de nuevo.');
  return { credentialId: b64u(A.raw), qx: comun[0][0], qy: comun[0][1] };
}
