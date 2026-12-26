#!/usr/bin/env node
// Mocoa — desactiva una cuenta del Club quitándole el KYC (ComplyKYC.revokeLevel). Se puede reactivar con kycGrant.js.
// Uso (en ~/mocoa-deploy): node desactivarCuenta.js <wallet> "<motivo>"   → firma con PRIVATE_KEY (compliance) de tu .env
'use strict';
require('dotenv').config();
const fs = require('fs');
const { ethers } = require('ethers');
const KYC = '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8';
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
console.log('desactivarCuenta v1');
(async () => {
  let wallet; try { wallet = ethers.getAddress(process.argv[2] || ''); } catch { fallo('Uso: node desactivarCuenta.js <wallet> "<motivo>"'); }
  const motivo = process.argv[3] || 'cuenta duplicada'; if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) fallo('Faltan RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const kyc = new ethers.Contract(KYC, JSON.parse(fs.readFileSync('artifacts/contracts_ComplyKYC_sol_ComplyKYC.abi', 'utf8')), w);
  const antes = Number(await kyc.getLevel(wallet)); console.log(`${wallet}: nivel actual ${antes}`);
  if (antes === 0) { console.log('Ya está sin KYC. Nada que hacer.'); return; }
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n; p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const t = await kyc.revokeLevel(wallet, motivo, { gasLimit: 200000n }); console.log('tx:', t.hash); await t.wait();
  console.log(`✓ Nivel ahora: ${await kyc.getLevel(wallet)} (motivo: ${motivo})`);
})().catch((e) => fallo(e.shortMessage || e.message));
