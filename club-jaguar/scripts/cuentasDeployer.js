#!/usr/bin/env node
// Mocoa — cuentas que el deployer creó directamente en las fábricas (lee sus transacciones a cada fábrica y el evento del recibo). Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const DEP = '0xAabd0aeBA6249fca5E398073791624EAF881Ef0E';
const FAB = { 'v1 (vieja)': '0x41Eb9c1125b6ff204e73DC4CCb1247F2140B216f', v2: '0xD35fBE2fa15A86531a79eBBaF08b32392ea32f6a', 'v3 (vigente)': '0x5Acd2Cfe3Cc704c86251867693d1e6178d1232Df' };
console.log('cuentasDeployer v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const kyc = new ethers.Contract('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', ['function getLevel(address) view returns (uint8)'], p);
  const jag = new ethers.Contract('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94', ['function balanceOf(address) view returns (uint256)'], p);
  const fin = await p.getBlockNumber(), dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), filas = [];
  for (const [nom, fab] of Object.entries(FAB)) for (let d = 0; d <= fin; d += 5_000_000) {
    let pk; do { let r, k = 0; for (;;) { try { r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + d.toString(16), toBlock: '0x' + Math.min(d + 4_999_999, fin).toString(16), fromAddress: DEP, toAddress: fab, category: ['external'], excludeZeroValue: false, withMetadata: true, maxCount: '0x3e8', order: 'asc', ...(pk ? { pageKey: pk } : {}) }]); break; } catch (e) { if (++k >= 4) throw e; await dormir(1500 * k); } }
      for (const t of r.transfers) {
        const rc = await p.getTransactionReceipt(t.hash); if (!rc || rc.status !== 1) continue;
        for (const l of rc.logs) { if (l.address.toLowerCase() !== fab.toLowerCase()) continue; let c = null; if (l.topics[1]) c = '0x' + l.topics[1].slice(26); else if (l.data.length >= 66) c = '0x' + l.data.slice(26, 66); try { c = ethers.getAddress(c); } catch { continue; } if ((await p.getCode(c)) !== '0x') filas.push({ f: t.metadata.blockTimestamp.slice(0, 16), c, nom, h: t.hash }); }
      } pk = r.pageKey; } while (pk);
  }
  const vistos = new Set(); console.log(`\nCUENTAS QUE EL DEPLOYER CREÓ DIRECTAMENTE:\n`);
  for (const x of filas) { if (vistos.has(x.c)) continue; vistos.add(x.c); console.log(`${x.f} UTC · ${x.c} · fábrica ${x.nom} · KYC ${await kyc.getLevel(x.c).catch(() => '?')} · JAG ${Number(ethers.formatEther(await jag.balanceOf(x.c).catch(() => 0n))).toFixed(2)} · ${x.h.slice(0, 12)}…`); }
  if (!vistos.size) console.log('Ninguna: el deployer no creó cuentas directamente (las creó cada usuario desde la página).');
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
