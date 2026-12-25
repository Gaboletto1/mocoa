// Prueba la entrada a la cuenta desde cualquier navegador: llave derivada de cédula+clave y recuperación de la llave pública de una passkey.
import { p256 } from '@noble/curves/p256'; import { derivarLlave, candidatasDeFirma } from '../ui/passkey.js'; import { createHash } from 'node:crypto';
let p = 0, f = 0; const t = (n, c) => { c ? p++ : f++; console.log(c ? 'OK   ' : 'FALLA', n); };
const hx = (n) => n.toString(16).padStart(64, '0');
// 1) derivación determinista y correcta
const a = await derivarLlave('frase larga de prueba', '1020304050'), b = await derivarLlave('frase larga de prueba', '1.020.304.050'), c = await derivarLlave('frase larga de prueba', '1020304051'), d2 = await derivarLlave('otra frase larga!', '1020304050');
t('misma cédula y clave dan la misma llave (formato de cédula indiferente)', a.d === b.d && a.qx === b.qx && a.qy === b.qy);
t('otra cédula o otra clave dan otra llave', a.qx !== c.qx && a.qx !== d2.qx);
const pub = p256.getPublicKey(hx(a.d), false);
t('la llave pública calculada coincide con la de noble', Buffer.from(pub.slice(1, 33)).toString('hex') === hx(a.qx) && Buffer.from(pub.slice(33)).toString('hex') === hx(a.qy));
let rechazo = 0; for (const [cl, ce] of [['corta', '1020304050'], ['1234567890123', '1020304050'], ['frase larga de prueba', '12']]) { try { await derivarLlave(cl, ce); } catch { rechazo++; } }
t('rechaza clave corta, clave solo números y cédula inválida', rechazo === 3);
// 2) recuperar la llave pública de firmas reales (WebCrypto, como una passkey)
let ok1 = 0, ok2 = 0; const N = 40;
for (let i = 0; i < N; i++) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']); const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const qx = BigInt('0x' + Buffer.from(raw.slice(1, 33)).toString('hex')), qy = BigInt('0x' + Buffer.from(raw.slice(33)).toString('hex'));
  const firmar = async () => { const m = crypto.getRandomValues(new Uint8Array(70)), s = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, m));
    return candidatasDeFirma(BigInt('0x' + Buffer.from(s.slice(0, 32)).toString('hex')), BigInt('0x' + Buffer.from(s.slice(32)).toString('hex')), BigInt('0x' + createHash('sha256').update(m).digest('hex'))); };
  const A = await firmar(), B = await firmar(), k = (q) => q[0] + ':' + q[1];
  if (A.some((q) => q[0] === qx && q[1] === qy)) ok1++;
  const comun = B.filter((q) => A.map(k).includes(k(q))); if (comun.length === 1 && comun[0][0] === qx && comun[0][1] === qy) ok2++;
}
t(`${N} firmas: la llave pública real está entre las 2 candidatas`, ok1 === N);
t(`${N} pares de firmas: la intersección da exactamente la llave real`, ok2 === N);
console.log(`\n${p} ok, ${f} fallas`); process.exit(f ? 1 : 0);
