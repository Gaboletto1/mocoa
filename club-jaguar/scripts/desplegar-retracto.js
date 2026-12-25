#!/usr/bin/env node
// Mocoa — despliega RetractWarranty V3 (garantía sobre el precio liquidado, startWindows seguro, retracto de servicios) y lo conecta al Escrow con setHoldModule.
// Ejecutar en ~/mocoa-deploy (usa su .env). Sin --ejecutar: compila y muestra el plan, sin enviar nada.
'use strict';
const fs = require('fs'), path = require('path');
require('dotenv').config();
const { ethers } = require('ethers');
const solc = require('solc');
const EJ = process.argv.includes('--ejecutar');
const A = (s) => ethers.getAddress(s.toLowerCase());
const D = { CORE: A('0x5149e014810c38883B436F54507C5D839634ffA4') };
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
(async () => {
  if (!process.env.RPC_URL) fallo('Falta RPC_URL en .env');
  const f = [path.join(__dirname, 'RetractWarrantyV3.sol'), path.join('contracts', 'RetractWarrantyV3.sol')].find((x) => fs.existsSync(x));
  if (!f) fallo('No encuentro RetractWarrantyV3.sol');
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'RW.sol': { content: fs.readFileSync(f, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 1 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } })));
  (out.errors || []).filter((e) => e.severity === 'error').forEach((e) => console.error(e.formattedMessage));
  if ((out.errors || []).some((e) => e.severity === 'error')) fallo('No compiló');
  const c = out.contracts['RW.sol'].RetractWarranty, bytes = c.evm.deployedBytecode.object.length / 2;
  console.log(`Compilado: ${bytes} bytes (límite 24576)`); if (bytes > 24576) fallo('Excede el límite de tamaño');

  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
  p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const core = new ethers.Contract(D.CORE, ['function holdModule() view returns (address)', 'function admin() view returns (address)', 'function setHoldModule(address)'], p);
  const [hm, admEsc] = [await core.holdModule(), await core.admin()];
  const viejo = new ethers.Contract(hm, ['function arbitration() view returns (address)', 'function moduleVersion() view returns (uint256)'], p);
  const arb = await viejo.arbitration(); const ver = await viejo.moduleVersion().catch(() => 1n);
  console.log('Módulo de retracto actual del Escrow:', hm, '(versión ' + ver + ')'); console.log('Arbitraje (se reutiliza):', arb);
  if (ver >= 3n) fallo('El Escrow ya usa la versión 3 o superior: no se continúa.');
  // Comprobación previa de TODO el despliegue (V3 + marketplace v8 + premios V2 + conexiones): si el gas está muy alto o el deployer no
  // alcanza, se detiene aquí, antes de enviar nada, para no dejar el sistema a medias.
  { const gi = process.argv.indexOf('--max-gwei'), tope = BigInt(Math.round(Number(gi >= 0 ? process.argv[gi + 1] : 350))) * 10n ** 9n;
    const crudo = (gp * 100n) / 115n, necesario = 10_500_000n * gp + ethers.parseEther('0.15');
    console.log(`Gas: ${ethers.formatUnits(crudo, 'gwei')} gwei (tope ${ethers.formatUnits(tope, 'gwei')}). El despliegue completo necesita ≈ ${Number(ethers.formatEther(necesario)).toFixed(2)} POL.`);
    if (process.env.PRIVATE_KEY) { const dir = new ethers.Wallet(process.env.PRIVATE_KEY).address, bal = await p.getBalance(dir);
      console.log(`Deployer ${dir}: ${Number(ethers.formatEther(bal)).toFixed(3)} POL`);
      if (EJ && crudo > tope) fallo('El gas está por encima del tope. Espera a que baje, o repite con --max-gwei N. No se envió nada.');
      if (EJ && bal < necesario) fallo(`Al deployer le faltan ≈ ${Number(ethers.formatEther(necesario - bal)).toFixed(2)} POL para el despliegue completo. Fondéalo y repite. No se envió nada.`); } }
  if (!EJ) { console.log('\nSimulación: no se envió nada. Usa --ejecutar para desplegar.'); return; }

  if (!process.env.PRIVATE_KEY) fallo('Falta PRIVATE_KEY en .env');
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  if (w.address.toLowerCase() !== admEsc.toLowerCase()) fallo('Esta clave no es la del admin del Escrow: no puede llamar setHoldModule. No se despliega.');
  const fab = new ethers.ContractFactory(c.abi, '0x' + c.evm.bytecode.object, w);
  const dtx = await fab.getDeployTransaction(D.CORE, arb, w.address);
  const est = await p.estimateGas({ ...dtx, from: w.address });
  const m = await w.sendTransaction({ ...dtx, type: 0, gasPrice: gp, gasLimit: (est * 13n) / 10n });
  console.log('deploy tx', m.hash); const rc = await m.wait(); const addr = rc.contractAddress; console.log('RetractWarrantyV3:', addr);
  try { fs.writeFileSync('deployed-retracto.json', JSON.stringify({ RetractWarranty: addr, version: 3, anterior: hm }, null, 2)); } catch (e) { console.error('(no se pudo guardar deployed-retracto.json: ' + e.message + ')'); }
  const cw = core.connect(w);
  const e2 = await cw.setHoldModule.estimateGas(addr);
  const t2 = await cw.setHoldModule(addr, { type: 0, gasPrice: gp, gasLimit: (e2 * 13n) / 10n }); await t2.wait();
  console.log('✓ El Escrow ahora usa RetractWarrantyV3 (setHoldModule).');
})().catch((e) => fallo(e.shortMessage || e.message));
