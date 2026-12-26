#!/usr/bin/env node
// Mocoa — quién recibió los ~12 POL que salieron del EntryPoint por la operación de 0x3238…. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', TX = '0x8df3ac7b00fa514b68e76aaf43d66afd32cd7c54d14a938a2361cf7aced2c80d';
console.log('quienCobro v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const ini = (await p.getTransactionReceipt(TX)).blockNumber; let pageKey; const h = [];
  do {
    const r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + ini.toString(16), toBlock: 'latest', fromAddress: EP, category: ['internal', 'external'], excludeZeroValue: true, withMetadata: true, maxCount: '0x3e8', ...(pageKey ? { pageKey } : {}) }]);
    for (const t of r.transfers) if (Number(t.value) > 11.9 && Number(t.value) < 12.1) h.push(t);
    pageKey = r.pageKey;
  } while (pageKey);
  if (!h.length) { console.log('No encontré una salida de ~12 POL desde el EntryPoint en ese rango.'); return; }
  for (const t of h) {
    const tx = await p.getTransaction(t.hash);
    console.log(`\nPago de ${t.value} POL`);
    console.log('  lo recibió (beneficiario):', t.to);
    console.log('  transacción:', t.hash, '| bloque', parseInt(t.blockNum, 16), '|', t.metadata.blockTimestamp);
    console.log('  la envió a la red (bundler):', tx.from, '| a:', tx.to);
    console.log('  Polygonscan: https://polygonscan.com/tx/' + t.hash);
  }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
