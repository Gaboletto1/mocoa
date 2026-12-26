#!/usr/bin/env node
// Mocoa — en qué se gastó el POL del deployer en los últimos días. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const DEP = '0xAabd0aeBA6249fca5E398073791624EAF881Ef0E';
const NOM = { '0x0000000071727De22E5E9d8BAf0edAc6f37da032': 'EntryPoint (depósitos al paymaster)', '0xAFD0542B6475cae646F4112677216095c2681604': 'Paymaster V2', '0x9781AD6C1993dA6fe7b68457F5b30Baf501646B6': 'Marketplace v8', '0x95C13A4837945a7E1c1b3D2d4c5BBE05C33b7dbD': 'RetractWarranty V3', '0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884': 'Premios V2', '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94': 'Token JAG', '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8': 'ComplyKYC', '0x85479Ba8C7AA029f8fb4BCD340B37042Fd6e69c4': 'Bienvenida V2', '0x5149e014810c38883B436F54507C5D839634ffA4': 'Escrow V7', '0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E': 'Registro de referidos', '(despliegue)': 'Despliegues de contratos nuevos' };
console.log('gastoDeployer v3');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const fin = await p.getBlockNumber(), ini = fin - 70000; // ≈ 40 horas
  const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
  // La consulta se parte en tramos de 7.000 bloques y cada tramo se reintenta: Alchemy corta las consultas largas.
  const traer = async (extra) => {
    const o = [];
    for (let a = ini; a <= fin; a += 7000) {
      const b = Math.min(a + 6999, fin); let pageKey;
      do {
        let r, k = 0;
        for (;;) { try { r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), category: ['external'], excludeZeroValue: false, withMetadata: true, maxCount: '0x3e8', order: 'asc', ...extra, ...(pageKey ? { pageKey } : {}) }]); break; } catch (e) { if (++k >= 4) throw e; await dormir(1500 * k); } }
        o.push(...r.transfers); pageKey = r.pageKey;
      } while (pageKey);
    }
    return o;
  };
  const ent = await traer({ toAddress: DEP }), sal = await traer({ fromAddress: DEP });
  console.log(`(${ent.length} movimientos de entrada y ${sal.length} de salida en el rango)`);
  let entro = 0n; console.log('\nENTRADAS de POL al deployer:');
  for (const t of ent) if (t.asset === 'POL' && Number(t.value) > 0) { entro += ethers.parseEther(String(t.value)); console.log(`  ${t.metadata.blockTimestamp.slice(0, 16)}  +${t.value} POL  desde ${t.from}`); }
  const por = {}; let gas = 0n, enviado = 0n; console.log('\nSALIDAS, una por una (fecha · destino · valor enviado · gas pagado · hash):');
  for (const t of sal) {
    const r = await p.getTransactionReceipt(t.hash); const f = r.gasUsed * r.gasPrice; gas += f;
    const dest = t.to ? ethers.getAddress(t.to) : '(despliegue)'; const v = Number(t.value || 0) > 0 && t.asset === 'POL' ? ethers.parseEther(String(t.value)) : 0n; enviado += v;
    console.log(`  ${t.metadata.blockTimestamp.slice(5, 16).replace('T', ' ')} · ${(NOM[dest] || dest).slice(0, 36)} · ${ethers.formatEther(v).slice(0, 8)} POL · gas ${ethers.formatEther(f).slice(0, 8)} POL · ${r.status ? 'ok' : 'FALLÓ'} · ${t.hash.slice(0, 12)}…`);
    const k = por[dest] = por[dest] || { n: 0, gas: 0n, val: 0n }; k.n++; k.gas += f; k.val += v;
  }
  console.log(`\nRESUMEN: ${sal.length} transacciones | gas pagado: ${ethers.formatEther(gas)} POL | POL enviado como valor: ${ethers.formatEther(enviado)} POL`);
  Object.entries(por).sort((a, b) => (b[1].gas + b[1].val > a[1].gas + a[1].val ? 1 : -1)).slice(0, 12).forEach(([a, k]) => console.log(`  ${(NOM[a] || a).padEnd(38)} ${String(k.n).padStart(3)} tx | gas ${ethers.formatEther(k.gas).slice(0, 8)} | enviado ${ethers.formatEther(k.val).slice(0, 8)} POL`));
  console.log(`\nTotal entró: ${ethers.formatEther(entro)} POL | saldo ahora: ${ethers.formatEther(await p.getBalance(DEP))} POL`);
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
