// Prueba la llave local: la aserción que genera passkey.js (asercionLocal) debe pasar el WebAuthnLib REAL (Solidity) tal como se desplegó.
import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc'; import { p256 } from '@noble/curves/p256';
import { asercionLocal, encodeAssertion } from '../ui/passkey.js';
const H = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20; import "./WebAuthnLib.sol";
contract H { function v(bytes32 c, bytes calldata s, uint256 qx, uint256 qy) external view returns (bool) { return WebAuthnLib.verify(c, s, qx, qy); } }`;
const src = { 'H.sol': { content: H }, 'WebAuthnLib.sol': { content: fs.readFileSync('../contracts/WebAuthnLib.sol', 'utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: src, settings: { optimizer: { enabled: true, runs: 1 }, evmVersion: 'shanghai', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } })));
(o.errors || []).filter((e) => e.severity === 'error').forEach((e) => console.log(e.formattedMessage));
const K = o.contracts['H.sol'].H, I = new ethers.Interface(K.abi);
// Precompilada RIP-7212 (0x100) emulada con node:crypto: devuelve 1 si la firma P-256 es válida.
const pre = { address: new Address(hexToBytes('0x0000000000000000000000000000000000000100')), function: async (inp) => {
  let ok = false; try { const d = inp.data; const h = d.slice(0, 32), r = d.slice(32, 64), s = d.slice(64, 96), x = d.slice(96, 128), y = d.slice(128, 160);
    const pub = new Uint8Array(65); pub[0] = 4; pub.set(x, 1); pub.set(y, 33);
    ok = p256.verify(new Uint8Array([...r, ...s]), h, pub, { lowS: false }); } catch { ok = false; }
  const out = new Uint8Array(32); if (ok) out[31] = 1; return { executionGasUsed: 3450n, returnValue: ok ? out : new Uint8Array(0) }; } };
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager(), customPrecompiles: [pre] });
const dep = await evm.runCall({ data: hexToBytes('0x' + K.evm.bytecode.object), gasLimit: 12_000_000n, caller: new Address(hexToBytes('0x' + '01'.padStart(40, '0'))) });
const addr = dep.createdAddress;
const verificar = async (ch, sig, qx, qy) => { const r = await evm.runCall({ to: addr, data: hexToBytes(I.encodeFunctionData('v', [ch, sig, qx, qy])), gasLimit: 12_000_000n });
  if (r.execResult.exceptionError) return 'revert'; return I.decodeFunctionResult('v', bytesToHex(r.execResult.returnValue))[0]; };
let p = 0, f = 0; const t = (n, c) => { c ? p++ : f++; console.log(c ? 'OK   ' : 'FALLA', n); };
const par = async () => { const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)); const priv = await crypto.subtle.importKey('pkcs8', await crypto.subtle.exportKey('pkcs8', kp.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { priv, qx: BigInt('0x' + Buffer.from(raw.slice(1, 33)).toString('hex')), qy: BigInt('0x' + Buffer.from(raw.slice(33)).toString('hex')) }; };
const K1 = await par(), K2 = await par();
const firmar = async (llave, ch) => encodeAssertion(ethers.AbiCoder, await asercionLocal(llave, ethers.getBytes(ch), 'gaboletto1.github.io', 'https://gaboletto1.github.io'));
let todas = 0; const N = 120;
for (let i = 0; i < N; i++) { const ch = ethers.hexlify(ethers.randomBytes(32)); if (await verificar(ch, await firmar(K1.priv, ch), K1.qx, K1.qy) === true) todas++; }
t(`${N} aserciones locales distintas pasan WebAuthnLib (incluye retos con + y / en base64url)`, todas === N);
const ch = ethers.hexlify(ethers.randomBytes(32)), sig = await firmar(K1.priv, ch);
t('la misma firma con otro reto se rechaza', (await verificar(ethers.hexlify(ethers.randomBytes(32)), sig, K1.qx, K1.qy)) === false);
t('la firma con la llave pública de otra persona se rechaza', (await verificar(ch, sig, K2.qx, K2.qy)) === false);
const cdjMal = await asercionLocal(K1.priv, ethers.getBytes(ch), 'gaboletto1.github.io', 'https://gaboletto1.github.io');
const roto = encodeAssertion(ethers.AbiCoder, { ...cdjMal, authData: Uint8Array.from([...cdjMal.authData.slice(0, 32), 0x01, ...cdjMal.authData.slice(33)]) });
t('sin la bandera de verificación de usuario (UV) se rechaza', (await verificar(ch, roto, K1.qx, K1.qy)) === false);
console.log(`\n${p} ok, ${f} fallas`); process.exit(f ? 1 : 0);
