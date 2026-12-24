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
