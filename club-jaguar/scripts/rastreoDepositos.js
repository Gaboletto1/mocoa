#!/usr/bin/env node
// Mocoa — valor de cada depósito del deployer al EntryPoint y a dónde salió el POL del primero. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const DEP = '0xAabd0aeBA6249fca5E398073791624EAF881Ef0E', EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
console.log('rastreoDepositos v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const fin = await p.getBlockNumber(), ini = fin - 70000, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const traer = async (extra, desde, hasta) => {
    const o = [];
    for (let a = desde; a <= hasta; a += 7000) {
      const b = Math.min(a + 6999, hasta); let pageKey;
      do { let r, k = 0; for (;;) { try { r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), category: ['external', 'internal'], excludeZeroValue: true, withMetadata: true, maxCount: '0x3e8', order: 'asc', ...extra, ...(pageKey ? { pageKey } : {}) }]); break; } catch (e) { if (++k >= 4) throw e; await dormir(1500 * k); } } o.push(...r.transfers); pageKey = r.pageKey; } while (pageKey);
    }
    return o;
  };
  const ent = await traer({ toAddress: DEP }, ini, fin);
  console.log('\nENTRADAS al deployer (valor, fecha, origen):'); for (const t of ent) console.log(`  +${t.value} ${t.asset} · ${t.metadata.blockTimestamp.slice(0, 16)} · desde ${t.from}`);
  const dep = (await traer({ fromAddress: DEP, toAddress: EP }, ini, fin)).filter((t) => t.category === 'external');
  console.log('\nDEPÓSITOS del deployer al EntryPoint (con su valor):'); for (const t of dep) console.log(`  ${t.value} ${t.asset} · ${t.metadata.blockTimestamp.slice(0, 16)} UTC · ${t.hash}`);
  if (!dep.length) return;
  const d1 = dep[0], bloque = parseInt(d1.blockNum, 16), v1 = Number(d1.value);
  const sal = (await traer({ fromAddress: EP }, bloque, fin)).filter((t) => Math.abs(Number(t.value) - v1) < Math.max(0.5, v1 * 0.08));
  console.log(`\nSALIDAS del EntryPoint de ≈${v1} POL después del primer depósito:`);
  if (!sal.length) console.log('  ninguna con ese tamaño (puede haberse repartido en varias)');
  for (const t of sal) { const tx = await p.getTransaction(t.hash); console.log(`  ${t.value} POL · ${t.metadata.blockTimestamp.slice(0, 16)} UTC · lo recibió ${t.to} · lo envió ${tx.from} · ${t.hash}`); }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
