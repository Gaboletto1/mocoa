#!/usr/bin/env node
// Mocoa — cuenta tus referidos directos leyendo el registro on-chain. Solo lectura. Ejecutar en ~/mocoa-deploy (usa su .env).
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const YO = (process.argv[2] || '0x9AC71896E96d4cfF3D04C9830e152844d7571dCA'), REG = '0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E';
console.log('referidos v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const mio = ethers.zeroPadValue(ethers.getAddress(YO), 32).toLowerCase(); const fin = await p.getBlockNumber();
  let ini = fin - 4_500_000, paso = 500_000; const hall = new Set(); let b = ini;
  while (b <= fin) {
    const hasta = Math.min(b + paso - 1, fin);
    try {
      const logs = await p.getLogs({ address: REG, fromBlock: b, toBlock: hasta });
      for (const l of logs) if (l.topics.some((t) => t.toLowerCase() === mio)) for (const t of l.topics) { if (t.toLowerCase() !== mio && /^0x0{24}/.test(t)) hall.add(ethers.getAddress('0x' + t.slice(26))); }
      b = hasta + 1;
    } catch (e) { paso = Math.floor(paso / 2); if (paso < 2000) { console.log('Tu RPC limita demasiado las consultas de eventos. Mira la pestaña "Events" de https://polygonscan.com/address/' + REG + '#events y busca tu dirección.'); return; } }
  }
  const dir = []; for (const a of hall) {
    for (const f of ['referrerOf', 'getReferrer', 'referrer', 'parentOf']) {
      try { const r = await new ethers.Contract(REG, [`function ${f}(address) view returns (address)`], p)[f](a); if (r.toLowerCase() === YO.toLowerCase()) { dir.push(a); break; } } catch { /* otro nombre */ }
    }
  }
  console.log('Direcciones ligadas a ti en el registro:', hall.size);
  console.log('Referidos directos confirmados:', dir.length); dir.forEach((a) => console.log('  ' + a));
  if (hall.size && !dir.length) { console.log('No pude confirmar el sentido de la relación; candidatas:'); [...hall].forEach((a) => console.log('  ' + a)); }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
