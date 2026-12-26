#!/usr/bin/env node
// Mocoa — fecha del primer referido registrado en la cadena: quienes recibieron JAG de la bienvenida/reserva/premios y su referidor. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const FUENTES = { Reserva: '0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3', 'Bienvenida V2': '0x85479Ba8C7AA029f8fb4BCD340B37042Fd6e69c4', 'Premios V2': '0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884' };
const JAG = '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94', REF = '0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E';
console.log('primerReferido v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const ref = new ethers.Contract(REF, ['function referredBy(address) view returns (address)'], p);
  const fin = await p.getBlockNumber(), dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), rec = new Map();
  for (const [n, a] of Object.entries(FUENTES)) for (let d = 0; d <= fin; d += 5_000_000) {
    const h = Math.min(d + 4_999_999, fin); let pageKey;
    do { let r, k = 0; for (;;) { try { r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + d.toString(16), toBlock: '0x' + h.toString(16), fromAddress: a, contractAddresses: [JAG], category: ['erc20'], withMetadata: true, maxCount: '0x3e8', order: 'asc', ...(pageKey ? { pageKey } : {}) }]); break; } catch (e) { if (++k >= 4) throw e; await dormir(1500 * k); } }
      for (const t of r.transfers) { const w = ethers.getAddress(t.to); if (!rec.has(w) || t.metadata.blockTimestamp < rec.get(w).fecha) rec.set(w, { fecha: t.metadata.blockTimestamp, fuente: n }); } pageKey = r.pageKey; } while (pageKey);
  }
  const filas = [...rec.entries()].sort((x, y) => x[1].fecha.localeCompare(y[1].fecha));
  console.log(`\nCUENTAS QUE RECIBIERON JAG del protocolo: ${filas.length}\n`);
  let primero = null;
  for (const [w, v] of filas) { const r = await ref.referredBy(w).catch(() => ethers.ZeroAddress), sin = r === ethers.ZeroAddress; if (!sin && !primero) primero = { w, r, f: v.fecha };
    console.log(`${v.fecha.slice(0, 16)} UTC · ${w} · desde ${v.fuente} · referidor: ${sin ? 'ninguno' : r}`); }
  console.log(primero ? `\nPRIMER REFERIDO EN LA CADENA: ${primero.w} (referidor ${primero.r}) · ${primero.f.slice(0, 16)} UTC` : '\nNingún receptor tiene referidor registrado.');
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
