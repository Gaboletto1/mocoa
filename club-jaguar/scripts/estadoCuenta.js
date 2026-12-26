#!/usr/bin/env node
// Mocoa — estado de una cuenta del Club (solo lectura): KYC, cédula, premios, JAG, referidor y uso de la reserva del paymaster. Ejecutar en ~/mocoa-deploy.
// Uso: node estadoCuenta.js <wallet>
'use strict';
require('dotenv').config();
const fs = require('fs');
const { ethers } = require('ethers');
const A = { KYC: '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', REWARD: '0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884', JAG: '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94', PM: '0xD478B9a53b07D0701E5749c418bc24D210eF5A84', REF: '0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E' };
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
console.log('estadoCuenta v1');
(async () => {
  let w; try { w = ethers.getAddress(process.argv[2] || ''); } catch { fallo('Uso: node estadoCuenta.js <wallet>'); }
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const kyc = new ethers.Contract(A.KYC, ['function getLevel(address) view returns (uint8)'], p);
  const rw = new ethers.Contract(A.REWARD, ['function docOf(address) view returns (bytes32)', 'function docUsed(bytes32) view returns (bool)', 'function docNavidadOk(bytes32) view returns (bool)', 'function docNavidadUsed(bytes32) view returns (bool)', 'function puedeReclamar(address) view returns (bool)', 'function puedeReclamarNavidad(address) view returns (bool)'], p);
  const jag = new ethers.Contract(A.JAG, ['function balanceOf(address) view returns (uint256)'], p);
  const pm = new ethers.Contract(A.PM, ['function reserveFallbacksUsed(address) view returns (uint256)'], p);
  const ref = new ethers.Contract(A.REF, ['function referredBy(address) view returns (address)'], p);
  const q = async (f, d = 'no disponible') => { try { return await f(); } catch { return d; } };
  const d = await rw.docOf(w), sinDoc = d === ethers.ZeroHash;
  console.log(`\nCuenta: ${w}`);
  console.log(`Contrato desplegado (cuenta creada): ${(await p.getCode(w)) !== '0x' ? 'sí' : 'no (todavía es solo una dirección)'}`);
  console.log(`KYC nivel: ${await q(() => kyc.getLevel(w))}`);
  console.log(`Cédula registrada para premios: ${sinDoc ? 'NO' : 'sí (' + d.slice(0, 12) + ')'}`);
  if (!sinDoc) {
    console.log(`  premio de publicar ya cobrado: ${await q(() => rw.docUsed(d))} · puede reclamarlo: ${await q(() => rw.puedeReclamar(w))}`);
    console.log(`  premio de Navidad: habilitado ${await q(() => rw.docNavidadOk(d))} · ya cobrado ${await q(() => rw.docNavidadUsed(d))} · puede reclamarlo ${await q(() => rw.puedeReclamarNavidad(w))}`);
  }
  console.log(`Saldo JAG: ${ethers.formatEther(await q(() => jag.balanceOf(w), 0n))} · POL: ${ethers.formatEther(await p.getBalance(w))}`);
  console.log(`Referidor registrado en la cadena (al reclamar bienvenida): ${await q(() => ref.referredBy(w))}`);
  console.log(`Usos de la reserva del paymaster V3 (máx 3): ${await q(() => pm.reserveFallbacksUsed(w))}`);
})().catch((e) => fallo(e.shortMessage || e.message));
