#!/usr/bin/env node
// Mocoa — lista TODAS las cuentas a las que el deployer les ha otorgado KYC en ComplyKYC (lee sus transacciones grantLevel). Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const fs = require('fs');
const { ethers } = require('ethers');
const DEP = '0xAabd0aeBA6249fca5E398073791624EAF881Ef0E', KYC = '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8';
console.log('verificados v3');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  let abi; try { abi = JSON.parse(fs.readFileSync('artifacts/contracts_ComplyKYC_sol_ComplyKYC.abi', 'utf8')); } catch { abi = ['function grantLevel(address,uint8,bytes32,uint256,string)', 'function getLevel(address) view returns (uint8)']; }
  const itf = new ethers.Interface(abi), kyc = new ethers.Contract(KYC, abi, p);
  const ref = new ethers.Contract('0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E', ['function referredBy(address) view returns (address)'], p);
  const fin = await p.getBlockNumber(), dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), txs = [];
  for (let a = 0; a <= fin; a += 5_000_000) {
    const b = Math.min(a + 4_999_999, fin); let pageKey;
    do { let r, k = 0; for (;;) { try { r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), fromAddress: DEP, toAddress: KYC, category: ['external'], excludeZeroValue: false, withMetadata: true, maxCount: '0x3e8', order: 'asc', ...(pageKey ? { pageKey } : {}) }]); break; } catch (e) { if (++k >= 4) throw e; await dormir(1500 * k); } } txs.push(...r.transfers); pageKey = r.pageKey; } while (pageKey);
  }
  const vistos = new Map();
  for (const t of txs) {
    const tx = await p.getTransaction(t.hash); let d; try { d = itf.parseTransaction({ data: tx.data }); } catch { continue; }
    if (d.name !== 'grantLevel') continue;
    const w = ethers.getAddress(d.args[0]); if (!vistos.has(w)) vistos.set(w, { doc: String(d.args[2]).slice(0, 12), nivel: Number(d.args[1]), fecha: t.metadata.blockTimestamp.slice(0, 16), hash: t.hash });
  }
  console.log(`\nCUENTAS VERIFICADAS por el deployer: ${vistos.size}\n`);
  let i = 0; for (const [w, v] of vistos) { const r = await ref.referredBy(w).catch(() => ethers.ZeroAddress); console.log(`${++i}. ${w} · nivel pedido ${v.nivel} · nivel actual ${await kyc.getLevel(w)} · cédula ${v.doc} · ${v.fecha} UTC · ${v.hash.slice(0, 12)}…\n     referidor en la cadena: ${r === ethers.ZeroAddress ? 'ninguno (no ha reclamado la bienvenida)' : r}`); }
  const por = {}; for (const [w, v] of vistos) (por[v.doc] = por[v.doc] || []).push(w);
  const rep = Object.entries(por).filter(([, l]) => l.length > 1);
  console.log(rep.length ? '\nMISMA CÉDULA EN MÁS DE UNA CUENTA:' : '\nNinguna cédula se repite en más de una cuenta.'); for (const [d, l] of rep) console.log(`  cédula ${d}: ${l.join(' · ')}`);
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
