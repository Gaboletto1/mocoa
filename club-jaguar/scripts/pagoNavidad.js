#!/usr/bin/env node
// Mocoa — paga a mano el premio de Navidad ($200.000 COP en JAG, al precio vigente del PriceRegistry) a quien quedó fuera de la ventana.
// Sale del saldo de JAG del deployer (la reserva solo paga por el contrato, que ya cerró la ventana). Una sola vez por dirección (queda en pagos-manuales.json).
// Uso (en ~/mocoa-deploy): node pagoNavidad.js <wallet>              → solo muestra, no envía
//                          node pagoNavidad.js <wallet> --ejecutar   → envía el JAG
'use strict';
require('dotenv').config();
const fs = require('fs');
const { ethers } = require('ethers');
const JAG = '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94', REWARD = '0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884', LIBRO = 'pagos-manuales.json';
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
console.log('pagoNavidad v1');
(async () => {
  let to; try { to = ethers.getAddress(process.argv[2] || ''); } catch { fallo('Uso: node pagoNavidad.js <wallet> [--ejecutar]'); }
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) fallo('Faltan RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const rw = new ethers.Contract(REWARD, ['function quoteNavidad() view returns (uint256)', 'function docOf(address) view returns (bytes32)', 'function docNavidadUsed(bytes32) view returns (bool)'], p);
  const jag = new ethers.Contract(JAG, ['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)'], w);
  const monto = await rw.quoteNavidad(), saldo = await jag.balanceOf(w.address), d = await rw.docOf(to);
  let libro = {}; try { libro = JSON.parse(fs.readFileSync(LIBRO, 'utf8')); } catch { /* primer pago */ }
  console.log(`Destino: ${to}\nMonto: ${ethers.formatEther(monto)} JAG ($200.000 COP al precio vigente)\nSaldo de JAG del deployer: ${ethers.formatEther(saldo)}`);
  if (d === ethers.ZeroHash) fallo('Esa cuenta no tiene cédula registrada: verifícala primero con kycGrant.js.');
  if (await rw.docNavidadUsed(d)) fallo('Esa cédula ya cobró el premio de Navidad por el contrato.');
  if (libro[to.toLowerCase()]) fallo(`Ya se le pagó a mano: ${libro[to.toLowerCase()].hash}`);
  if (saldo < monto) fallo('El deployer no tiene JAG suficiente.');
  if (!process.argv.includes('--ejecutar')) { console.log('\n(simulación: agrega --ejecutar para enviar)'); return; }
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n; p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const t = await jag.transfer(to, monto, { gasLimit: 120000n }); console.log('tx:', t.hash); await t.wait();
  libro[to.toLowerCase()] = { hash: t.hash, jag: ethers.formatEther(monto), fecha: new Date().toISOString() }; fs.writeFileSync(LIBRO, JSON.stringify(libro, null, 2));
  console.log(`✓ Enviados ${ethers.formatEther(monto)} JAG a ${to}`);
})().catch((e) => fallo(e.shortMessage || e.message));
