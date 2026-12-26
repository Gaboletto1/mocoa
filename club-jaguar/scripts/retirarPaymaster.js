#!/usr/bin/env node
// Mocoa — saca TODO el depósito del paymaster V2 en el EntryPoint y lo devuelve al deployer.
// Uso (en ~/mocoa-deploy): node retirarPaymaster.js              → solo muestra, no envía
//                          node retirarPaymaster.js --ejecutar   → retira todo al deployer
// Firma con PRIVATE_KEY (deployer, dueño del paymaster) de tu .env.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', PM = '0xAFD0542B6475cae646F4112677216095c2681604';
const EJ = process.argv.includes('--ejecutar');
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
console.log('retirarPaymaster v1');
(async () => {
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) fallo('Faltan RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const ep = new ethers.Contract(EP, ['function balanceOf(address) view returns (uint256)'], p);
  const pm = new ethers.Contract(PM, ['function owner() view returns (address)', 'function withdrawFromEntryPoint(address to, uint256 amount)'], w);
  const dueno = await pm.owner(); if (dueno.toLowerCase() !== w.address.toLowerCase()) fallo(`Tu wallet ${w.address} no es el dueño del paymaster (${dueno}).`);
  const dep = await ep.balanceOf(PM), bal = await p.getBalance(w.address);
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n; p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  console.log(`Depósito del paymaster V2: ${ethers.formatEther(dep)} POL`);
  console.log(`Destino: ${w.address} (saldo ${ethers.formatEther(bal)} POL)`);
  if (dep === 0n) { console.log('Nada que retirar.'); return; }
  if (!EJ) { console.log('\n(simulación: agrega --ejecutar para retirar)'); return; }
  const t = await pm.withdrawFromEntryPoint(w.address, dep, { gasLimit: 120000n }); console.log('tx:', t.hash); await t.wait();
  console.log(`✓ Depósito del V2 ahora: ${ethers.formatEther(await ep.balanceOf(PM))} POL`);
})().catch((e) => fallo(e.shortMessage || e.message));
