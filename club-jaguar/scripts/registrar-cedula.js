#!/usr/bin/env node
// Mocoa — registra en el módulo de premios la cédula de un Clubber (una recompensa por cédula, no por wallet).
// Se ejecuta en ~/mocoa-deploy junto con kycGrant.js, con la misma cédula que se verificó.
//   node registrar-cedula.js <wallet> <cedula>                       simulación (no envía nada)
//   node registrar-cedula.js <wallet> <cedula> --ejecutar [--modulo 0x..]
// El módulo se toma de deployed-recompensa.json (lo escribe recompensa.js) o de --modulo.
'use strict';
const fs = require('fs');
require('dotenv').config();
const { ethers } = require('ethers');
const a = process.argv.slice(2), EJ = a.includes('--ejecutar');
const pos = a.filter((x, i) => !x.startsWith('--') && a[i - 1] !== '--modulo');
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
(async () => {
  const [wallet, cedula] = pos;
  if (!wallet || !ethers.isAddress(wallet) || !cedula) fallo('Uso: node registrar-cedula.js <wallet> <cedula> [--ejecutar]');
  const mi = a.indexOf('--modulo'); let mod = mi >= 0 ? a[mi + 1] : null;
  if (!mod) { try { mod = JSON.parse(fs.readFileSync('deployed-recompensa.json', 'utf8')).FirstListingReward; } catch { fallo('No encuentro el módulo: usa --modulo 0x.. o corre antes recompensa.js'); } }
  if (!ethers.isAddress(mod)) fallo('Dirección del módulo inválida');
  const doc = ethers.keccak256(ethers.toUtf8Bytes(String(cedula).replace(/\D/g, '')));
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) fallo('Faltan RPC_URL o PRIVATE_KEY en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const c = new ethers.Contract(mod, ['function compliance() view returns (address)', 'function docOf(address) view returns (bytes32)', 'function docUsed(bytes32) view returns (bool)', 'function registrar(address,bytes32)'], w);
  if ((await c.compliance()).toLowerCase() !== w.address.toLowerCase()) fallo('Tu PRIVATE_KEY no es la wallet de compliance del módulo.');
  const actual = await c.docOf(wallet);
  if (actual === doc) { console.log('Ya estaba registrada con esa cédula. Nada que hacer.'); return; }
  console.log(`Wallet ${wallet} → cédula (hash) ${doc.slice(0, 12)}…  ${(await c.docUsed(doc)) ? '· ESA CÉDULA YA COBRÓ: la wallet no recibirá premio' : '· la cédula aún no ha cobrado'}`);
  if (!EJ) { console.log('Simulación: no se envió nada. Añade --ejecutar para registrar.'); return; }
  const tx = await c.registrar(wallet, doc); console.log('tx', tx.hash); await tx.wait(); console.log('✓ Registrada.');
})().catch((e) => fallo(e.shortMessage || e.message));
