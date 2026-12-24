#!/usr/bin/env node
// Mocoa — activa el oráculo automático de la TRM. Ejecutar UNA vez en ~/mocoa-deploy (usa su .env).
// Crea una billetera exclusiva (solo puede actualizar la TRM), la nombra TRMOracle y le envía POL para el gas.
'use strict';
const fs = require('fs');
require('dotenv').config();
const { ethers } = require('ethers');
const REGISTRY = '0x519EB5229868D133450E89E6E0b6A3ae150B1713';
(async () => {
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) throw new Error('Falta RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
  p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const admin = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  let key = process.env.TRM_ORACLE_KEY;
  if (!key) { key = ethers.Wallet.createRandom().privateKey; fs.appendFileSync('.env', `TRM_ORACLE_KEY=${key}\n`); console.log('Billetera del oráculo creada y guardada en .env (TRM_ORACLE_KEY).'); }
  const oraculo = new ethers.Wallet(key, p);
  console.log('Billetera del oráculo:', oraculo.address);
  const reg = new ethers.Contract(REGISTRY, ['function setTRMOracle(address)'], admin);
  const tx = await reg.setTRMOracle(oraculo.address, { type: 0, gasPrice: gp, gasLimit: 120000n });
  console.log('setTRMOracle tx', tx.hash); await tx.wait();
  if ((await p.getBalance(oraculo.address)) < ethers.parseEther('0.5')) {
    const t2 = await admin.sendTransaction({ to: oraculo.address, value: ethers.parseEther('1'), type: 0, gasPrice: gp }); await t2.wait();
    console.log('1 POL enviado al oráculo para gas.');
  }
  console.log('\nÚltimo paso, una sola vez: copia el valor de TRM_ORACLE_KEY de ~/mocoa-deploy/.env y guárdalo como secreto en GitHub:');
  console.log('https://github.com/Gaboletto1/mocoa/settings/secrets/actions/new  (nombre: TRM_ORACLE_KEY)');
  console.log('No pegues esa llave en ningún chat.');
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
