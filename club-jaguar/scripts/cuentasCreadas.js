#!/usr/bin/env node
// Mocoa — lista TODAS las cuentas (SmartAccount) creadas por las tres fábricas (v1, v2, v3), con fecha, KYC y JAG. Solo lectura. Ejecutar en ~/mocoa-deploy.
// Lee los eventos de cada fábrica con ventanas de bloques que se achican solas si el RPC se queja.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const FAB = { 'v1 (vieja)': '0x41Eb9c1125b6ff204e73DC4CCb1247F2140B216f', 'v2': '0xD35fBE2fa15A86531a79eBBaF08b32392ea32f6a', 'v3 (vigente)': '0x5Acd2Cfe3Cc704c86251867693d1e6178d1232Df' };
const MIOS = { '0x9AC71896E96d4cfF3D04C9830e152844d7571dCA': 'tuya (passkey)', '0xec6d6A90733A07E5e8c537380ACB328319Db8563': 'tuya (MetaMask)', '0xAabd0aeBA6249fca5E398073791624EAF881Ef0E': 'deployer', '0xB6E539A090E34C4Bd945554aA2FEBE7F59d4Df70': 'pruebas', '0xDdDa62b4523C386279872Feb50f518fEBFB2897C': 'pruebas', '0xf77936b8304b6880abb00B69984D7D9EE5E58Fd2': 'prueba de cuenta (agosto)' };
const RPCS = [process.env.RPC_URL, 'https://polygon-bor-rpc.publicnode.com', 'https://polygon.llamarpc.com', 'https://1rpc.io/matic'].filter(Boolean);
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
console.log('cuentasCreadas v1');
(async () => {
  const p0 = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const fin = await p0.getBlockNumber(), ini = fin - 5_600_000; // ≈ 140 días: cubre desde agosto
  const kyc = new ethers.Contract('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', ['function getLevel(address) view returns (uint8)'], p0);
  const jag = new ethers.Contract('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94', ['function balanceOf(address) view returns (uint256)'], p0);
  const hallados = new Map();
  for (const [nom, fab] of Object.entries(FAB)) {
    let hecho = false;
    for (const url of RPCS) {
      const p = new ethers.JsonRpcProvider(url, 137, { staticNetwork: true }); let paso = 400_000, a = ini, logs = [], malo = false;
      while (a <= fin && !malo) {
        const b = Math.min(a + paso - 1, fin);
        try { logs.push(...await p.send('eth_getLogs', [{ address: fab, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16) }])); a = b + 1; }
        catch (e) { if (paso > 20) paso = Math.max(20, Math.floor(paso / 4)); else { malo = true; } await dormir(300); }
        if (paso < 2000 && (a - ini) / 2000 > 2500) { malo = true; } // demasiado lento con este RPC
      }
      if (malo) { console.log(`  ${nom}: el RPC ${url.slice(0, 30)}… no sirve para esto, pruebo otro`); continue; }
      for (const l of logs) {
        let c = null; if (l.topics[1]) c = '0x' + l.topics[1].slice(26); else if (l.data.length >= 66) c = '0x' + l.data.slice(26, 66);
        try { c = ethers.getAddress(c); } catch { continue; }
        if (!hallados.has(c)) hallados.set(c, { fab: nom, bloque: parseInt(l.blockNumber, 16) });
      }
      console.log(`  ${nom}: ${logs.length} eventos`); hecho = true; break;
    }
    if (!hecho) console.log(`  ${nom}: NO se pudo leer con ningún RPC`);
  }
  const filas = [...hallados.entries()].sort((x, y) => x[1].bloque - y[1].bloque);
  console.log(`\nCUENTAS CREADAS POR LAS FÁBRICAS: ${filas.length}\n`);
  for (const [c, v] of filas) {
    if ((await p0.getCode(c)) === '0x') continue;
    const blk = await p0.getBlock(v.bloque).catch(() => null), f = blk ? new Date(blk.timestamp * 1000).toISOString().slice(0, 16) : '?';
    console.log(`${f} UTC · ${c} · fábrica ${v.fab} · KYC ${await kyc.getLevel(c).catch(() => '?')} · JAG ${Number(ethers.formatEther(await jag.balanceOf(c).catch(() => 0n))).toFixed(2)} · ${MIOS[c] || ''}`);
  }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
