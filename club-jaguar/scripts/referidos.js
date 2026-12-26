#!/usr/bin/env node
// Mocoa — cuenta tus referidos directos. Solo lectura. Ejecutar en ~/mocoa-deploy (usa su .env).
// Método: lista quién recibió JAG de la Reserva (bienvenida y premios) con la API de transferencias de Alchemy y le pregunta al registro quién es el referidor de cada uno.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const YO = ethers.getAddress(process.argv[2] || '0x9AC71896E96d4cfF3D04C9830e152844d7571dCA');
const REG = '0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E', FUENTES = ['0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3', '0x85479Ba8C7AA029f8fb4BCD340B37042Fd6e69c4', '0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884'], JAG = '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94';
console.log('referidos v3');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const cand = new Set();
  try {
    for (const src of FUENTES) {
      let pageKey, n = 0;
      do {
        const r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x0', toBlock: 'latest', fromAddress: src, contractAddresses: [JAG], category: ['erc20'], excludeZeroValue: true, maxCount: '0x3e8', ...(pageKey ? { pageKey } : {}) }]);
        for (const t of r.transfers) if (t.to) { cand.add(ethers.getAddress(t.to)); n++; }
        pageKey = r.pageKey;
      } while (pageKey);
      console.log('Transferencias de JAG enviadas por ' + src + ': ' + n);
    }
  } catch (e) { console.error('✗ Tu RPC no admite alchemy_getAssetTransfers: ' + (e.shortMessage || e.message)); process.exit(1); }
  console.log('Direcciones distintas que recibieron JAG:', cand.size);
  const reg = new ethers.Contract(REG, ['function referredBy(address) view returns (address)'], p);
  const mios = [];
  for (const a of cand) { try { const r = await reg.referredBy(a); if (r.toLowerCase() === YO.toLowerCase()) mios.push(a); } catch { /* sin dato */ } }
  console.log(`\nReferidos directos de ${YO}: ${mios.length}`); mios.forEach((a) => console.log('  ' + a));
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
