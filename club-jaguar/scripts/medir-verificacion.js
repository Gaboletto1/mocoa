#!/usr/bin/env node
// Mocoa — mide cuánto gas consume de verdad la validación de la firma passkey frente a lo que estima el bundler con firma vacía.
// Solo lectura: no envía ninguna transacción. Ejecutar en ~/mocoa-deploy (usa su .env).
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const CUENTA = process.argv[2] || '0x9AC71896E96d4cfF3D04C9830e152844d7571dCA';
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', JAG = '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94';
const PM = '0xAFD0542B6475cae646F4112677216095c2681604', RP_ID = 'gaboletto1.github.io', ORIGEN = 'https://gaboletto1.github.io';
const BUNDLER = 'https://public.pimlico.io/v2/137/rpc';
const h16 = (n) => ethers.toBeHex(BigInt(n), 16).slice(2);
const b64u = (hex) => Buffer.from(hex.slice(2), 'hex').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const ep = new ethers.Contract(EP, ['function getNonce(address,uint192) view returns (uint256)',
    'function getUserOpHash((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)) view returns (bytes32)'], p);
  const acc = new ethers.Interface(['function execute(address,uint256,bytes)',
    'function validateUserOp((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes),bytes32,uint256) returns (uint256)']);
  const callData = acc.encodeFunctionData('execute', [JAG, 0, new ethers.Interface(['function approve(address,uint256)']).encodeFunctionData('approve', [PM, ethers.MaxUint256])]);
  const nonce = await ep.getNonce(CUENTA, 0);
  const ver = 1200000n, call = 500000n, pre = 150000n, pmVer = 600000n, pmPost = 200000n, maxFee = 600000000000n, prio = 30000000000n;
  const pmAndData = PM + h16(pmVer) + h16(pmPost);
  const op = (sig) => [CUENTA, nonce, '0x', callData, '0x' + h16(ver) + h16(call), pre, '0x' + h16(prio) + h16(maxFee), pmAndData, sig];
  const hash = await ep.getUserOpHash(op('0x'));
  // firma con la forma exacta que verifica WebAuthnLib (flags correctos, challenge correcto), pero r y s inventados:
  // recorre todo el camino de verificación y termina en "firma inválida", igual que la real salvo por el resultado.
  const authData = ethers.concat([ethers.sha256(ethers.toUtf8Bytes(RP_ID)), '0x05', '0x00000000']);
  const cdj = `{"type":"webauthn.get","challenge":"${b64u(hash)}","origin":"${ORIGEN}","crossOrigin":false}`;
  const completa = ethers.AbiCoder.defaultAbiCoder().encode(['tuple(bytes,string,uint256,uint256,uint256,uint256)'],
    [[authData, cdj, cdj.indexOf('"challenge":"'), cdj.indexOf('"type":"webauthn.get"'), 2n ** 200n + 12345n, 2n ** 200n + 67890n]]);
  const medir = async (sig) => { try { return Number(await p.estimateGas({ from: EP, to: CUENTA, data: acc.encodeFunctionData('validateUserOp', [op(sig), hash, 0]) })); } catch (e) { return 'revierte: ' + (e.shortMessage || e.message); } };
  const base = await medir('0x'), full = await medir(completa);
  console.log('Validación con firma vacía   :', base, '(gas, incluye ~21.000 de base)');
  console.log('Validación con firma completa:', full, '(gas, incluye ~21.000 de base)');
  const rpc = async (m, pr) => { const r = await (await fetch(BUNDLER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: pr }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
  const json = (sig) => ({ sender: CUENTA, nonce: ethers.toBeHex(nonce), callData, callGasLimit: ethers.toBeHex(call), verificationGasLimit: ethers.toBeHex(ver), preVerificationGas: ethers.toBeHex(pre),
    maxFeePerGas: ethers.toBeHex(maxFee), maxPriorityFeePerGas: ethers.toBeHex(prio), paymaster: PM, paymasterVerificationGasLimit: ethers.toBeHex(pmVer), paymasterPostOpGasLimit: ethers.toBeHex(pmPost), paymasterData: '0x', signature: sig });
  for (const [n, s] of [['vacía (lo que hace la interfaz)', '0x'], ['completa', completa]]) {
    try { const e = await rpc('eth_estimateUserOperationGas', [json(s), EP]); const v = BigInt(e.verificationGasLimit); console.log(`Bundler con firma ${n}: verificationGasLimit = ${v} → con margen 1,2 = ${(v * 12n) / 10n}`); }
    catch (e) { console.log(`Bundler con firma ${n}: error: ${e.message}`); }
  }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
