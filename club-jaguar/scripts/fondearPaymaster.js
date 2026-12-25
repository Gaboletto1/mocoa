#!/usr/bin/env node
// Mocoa — repone el depósito del paymaster en el EntryPoint (de ahí sale el gas que pagan los Clubbers en JAG).
// Uso (en ~/mocoa-deploy): node fondearPaymaster.js            → solo muestra estado, no envía nada
//                          node fondearPaymaster.js --monto 10 --ejecutar   → deposita 10 POL desde el deployer
// Firma con PRIVATE_KEY (deployer) de tu .env; EntryPoint.depositTo(paymaster) lo puede llamar cualquiera.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', PM = '0xAFD0542B6475cae646F4112677216095c2681604';
const EJ = process.argv.includes('--ejecutar'), mi = process.argv.indexOf('--monto');
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
const pol = (v) => Number(ethers.formatEther(v)).toFixed(4);
console.log('fondearPaymaster v1');
(async () => {
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) fallo('Faltan RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const ep = new ethers.Contract(EP, ['function balanceOf(address) view returns (uint256)', 'function depositTo(address) payable'], w);
  const dep = await ep.balanceOf(PM), bal = await p.getBalance(w.address);
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n; p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  console.log(`Depósito del paymaster en el EntryPoint: ${pol(dep)} POL`);
  console.log(`Cada operación reserva ≈ 2,6 POL por adelantado y consume ≈ 0,2–0,3 POL reales.`);
  console.log(`Tu wallet ${w.address}: ${pol(bal)} POL`);
  if (mi < 0) { console.log('\nPara depositar: node fondearPaymaster.js --monto <POL> --ejecutar'); return; }
  const monto = ethers.parseEther(process.argv[mi + 1] || '0'); if (monto <= 0n) fallo('Monto inválido');
  const costo = gp * 80000n; if (bal < monto + costo) fallo(`No alcanza: tienes ${pol(bal)} POL y necesitas ${pol(monto + costo)} POL (monto + gas).`);
  console.log(`\nDepositará ${pol(monto)} POL en el paymaster ${PM}`);
  if (!EJ) { console.log('(simulación: agrega --ejecutar para enviar)'); return; }
  const t = await ep.depositTo(PM, { value: monto, gasLimit: 80000n }); console.log('tx:', t.hash); await t.wait();
  console.log(`✓ Depósito ahora: ${pol(await ep.balanceOf(PM))} POL`);
})().catch((e) => fallo(e.shortMessage || e.message));
