#!/usr/bin/env node
// Mocoa — completa el POL del deployer para el despliegue completo (RetractWarranty V3 + marketplace v8 + premios V2).
// Mueve POL SOLO entre tus propias billeteras de .env, firmado aquí en tu Termux:
//   origen 1: compradora de pruebas (TEST_PRIVATE_KEY) → destino: deployer 0xAabd…Ef0E
//   origen 2: árbitro de pruebas (ARB_PRIVATE_KEY)     → destino: deployer 0xAabd…Ef0E (solo si aún falta)
// Cada billetera de origen conserva 0,01 POL. Sin --ejecutar: solo muestra el plan, no envía nada.
// Si el gas está por encima de --max-gwei (350 por defecto) no mueve nada.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EJ = process.argv.includes('--ejecutar');
const A = (s) => ethers.getAddress(s.toLowerCase());
const DEPLOYER = A('0xAabd0aeBA6249fca5E398073791624EAF881Ef0E');
const ORIGENES = [
  { n: 'compradora de pruebas', env: 'TEST_PRIVATE_KEY', esperada: A('0xB6E539A090E34C4Bd945554aA2FEBE7F59d4Df70') },
  { n: 'árbitro de pruebas', env: 'ARB_PRIVATE_KEY', esperada: A('0xDdDa62b4523C386279872Feb50f518fEBFB2897C') },
];
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
const pol = (v) => Number(ethers.formatEther(v)).toFixed(4);
(async () => {
  if (!process.env.RPC_URL) fallo('Falta RPC_URL en .env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n, crudo = (gp * 100n) / 115n;
  p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const gi = process.argv.indexOf('--max-gwei'), tope = BigInt(Math.round(Number(gi >= 0 ? process.argv[gi + 1] : 350))) * 10n ** 9n;
  const necesario = 10_500_000n * gp + ethers.parseEther('0.15'); // mismo cálculo que desplegar-retracto.js
  const bal = await p.getBalance(DEPLOYER);
  console.log(`Gas: ${ethers.formatUnits(crudo, 'gwei')} gwei (tope ${ethers.formatUnits(tope, 'gwei')})`);
  console.log(`Deployer ${DEPLOYER}: ${pol(bal)} POL · necesita ≈ ${pol(necesario)} POL`);
  if (EJ && crudo > tope) fallo('El gas está por encima del tope. No se movió nada. Espera a que baje o repite con --max-gwei N.');
  let falta = necesario > bal ? necesario - bal : 0n;
  if (falta === 0n) { console.log('✓ El deployer ya tiene lo necesario. No hace falta mover nada.'); return; }
  console.log(`Faltan ≈ ${pol(falta)} POL.`);
  const reserva = ethers.parseEther('0.01'), fee = gp * 21000n;
  const plan = [];
  for (const o of ORIGENES) {
    if (falta === 0n) break;
    const k = process.env[o.env]; if (!k) { console.log(`${o.n}: OMITIDA (falta ${o.env} en .env)`); continue; }
    const w = new ethers.Wallet(k, p);
    if (w.address.toLowerCase() !== o.esperada.toLowerCase()) fallo(`${o.env} no corresponde a ${o.esperada}. No se mueve nada.`);
    const b = await p.getBalance(w.address), libre = b > reserva + fee ? b - reserva - fee : 0n, monto = libre < falta ? libre : falta;
    console.log(`${o.n} ${w.address}: ${pol(b)} POL → enviar ${pol(monto)} POL a ${DEPLOYER}`);
    if (monto > 0n) { plan.push({ w, monto }); falta -= monto; }
  }
  if (falta > 0n) console.log(`⚠ Aun así faltarían ≈ ${pol(falta)} POL: habría que fondear el deployer desde otra billetera.`);
  if (!EJ) { console.log('\nSimulación: no se envió nada. Usa --ejecutar para mover estos POL.'); return; }
  if (!plan.length) fallo('No hay con qué fondear desde las billeteras de prueba.');
  for (const { w, monto } of plan) {
    const t = await w.sendTransaction({ to: DEPLOYER, value: monto, type: 0, gasPrice: gp, gasLimit: 21000 });
    console.log('POL tx', t.hash); await t.wait();
  }
  console.log(`✓ Deployer con ${pol(await p.getBalance(DEPLOYER))} POL.`);
  if (falta > 0n) fallo('Aún falta POL para el despliegue completo; desplegar-retracto.js se detendrá antes de enviar nada.');
})().catch((e) => fallo(e.shortMessage || e.message));
