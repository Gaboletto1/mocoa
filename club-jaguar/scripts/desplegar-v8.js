#!/usr/bin/env node
// Mocoa — despliega ClubberMarketplaceV8 (como el v7, más anuncios de compra "busco X" con depósito bloqueado) y lo conecta al núcleo del Escrow. Ejecutar en ~/mocoa-deploy (usa su .env).
// Sin --ejecutar: compila, comprueba la escala del PriceRegistry y muestra el plan, sin enviar nada.
'use strict';
const fs = require('fs'), path = require('path');
require('dotenv').config();
const { ethers } = require('ethers');
const solc = require('solc');
const EJ = process.argv.includes('--ejecutar');
const A = (s) => ethers.getAddress(s.toLowerCase());
const D = {
  CORE: A('0x5149e014810c38883B436F54507C5D839634ffA4'), KYC: A('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8'),
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'), REF: A('0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E'),
  HOLD: A((() => { try { { const j = JSON.parse(fs.readFileSync('deployed-retracto.json', 'utf8')); return j.RetractWarranty || j.RetractWarrantyV2; } } catch { return '0xb6B2716347cb836C4E17225498a04caebd43c960'; } })()),
  PRICE: A('0x519EB5229868D133450E89E6E0b6A3ae150B1713'), // HOLD: V2 si ya se desplegó
};
const RATE_SCALE = 1n; // comprobado on-chain: getJAGPrice()[0] = 14716 = 147,16 COP en centavos (escala 1)
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
(async () => {
  if (!process.env.RPC_URL) fallo('Falta RPC_URL en .env');
  const f = [path.join(__dirname, 'ClubberMarketplaceV8.sol'), path.join('contracts', 'ClubberMarketplaceV8.sol')].find((x) => fs.existsSync(x));
  if (!f) fallo('No encuentro ClubberMarketplaceV8.sol');
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'V8.sol': { content: fs.readFileSync(f, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 1 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } })));
  (out.errors || []).filter((e) => e.severity === 'error').forEach((e) => console.error(e.formattedMessage));
  if ((out.errors || []).some((e) => e.severity === 'error')) fallo('No compiló');
  const c = out.contracts['V8.sol'].ClubberMarketplaceV8, bytes = c.evm.deployedBytecode.object.length / 2;
  console.log(`Compilado: ${bytes} bytes (límite 24576)`); if (bytes > 24576) fallo('Excede el límite de tamaño');

  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
  p.getFeeData = async () => new ethers.FeeData(gp, null, null);
  const reg = new ethers.Contract(D.PRICE, ['function getJAGPrice() view returns (uint256,uint256,uint256,uint256,uint256)'], p);
  const rate = (await reg.getJAGPrice())[0];
  const copPorJag = Number(rate) / Number(RATE_SCALE) / 100;
  console.log(`PriceRegistry: ${rate} → 1 JAG = $${copPorJag.toFixed(2)} COP con escala ${RATE_SCALE}`);
  if (!(copPorJag >= 10 && copPorJag <= 100000)) fallo('La escala no cuadra: el precio implícito del JAG no es razonable. NO se despliega.');
  console.log('✓ La escala es coherente (esperado: cerca de $147 COP).');
  if (!EJ) { console.log('\nSimulación: no se envió nada. Usa --ejecutar para desplegar.'); return; }

  if (!process.env.PRIVATE_KEY) fallo('Falta PRIVATE_KEY en .env');
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  const args = [D.CORE, D.KYC, D.JAG, D.REF, D.HOLD, D.PRICE, RATE_SCALE];
  const ci = process.argv.indexOf('--conectar');
  let addr;
  if (ci >= 0) { // solo conecta un v8 ya desplegado, sin desplegar de nuevo
    addr = A(process.argv[ci + 1] || fallo('Uso: --conectar 0x<direccion del v8>'));
    if ((await p.getCode(addr)) === '0x') fallo('No hay contrato en esa direccion.');
    console.log('Usando v8 ya desplegado:', addr);
  } else {
    const fab = new ethers.ContractFactory(c.abi, '0x' + c.evm.bytecode.object, w);
    const dtx = await fab.getDeployTransaction(...args);
    const est = await p.estimateGas({ ...dtx, from: w.address });
    const m = await w.sendTransaction({ ...dtx, type: 0, gasPrice: gp, gasLimit: (est * 13n) / 10n });
    console.log('deploy tx', m.hash); const rc = await m.wait();
    addr = rc.contractAddress; console.log('ClubberMarketplaceV8:', addr);
  }
  try { fs.writeFileSync('deployed-v8.json', JSON.stringify({ ClubberMarketplaceV8: addr, args: args.map(String) }, null, 2)); } catch (e) { console.error('(no se pudo guardar deployed-v8.json: ' + e.message + ')'); }
  try {
    const core = new ethers.Contract(D.CORE, ['function setOperator(address,bool)','function authorizedOperators(address) view returns (bool)'], w);
    const ri = process.argv.indexOf('--retirar');
    if (ri >= 0) { const v = A(process.argv[ri + 1] || fallo('Uso: --retirar 0x<marketplace anterior>')); if (await core.authorizedOperators(v)) { const t0 = await core.setOperator(v, false, { type: 0, gasPrice: gp, gasLimit: 120000n }); await t0.wait(); console.log('✓ Marketplace anterior retirado como operador:', v); } }
    if (await core.authorizedOperators(addr)) { console.log('✓ Ya estaba autorizado como operador.'); return; }
    const e2 = await core.setOperator.estimateGas(addr, true);
    const t2 = await core.setOperator(addr, true, { type: 0, gasPrice: gp, gasLimit: (e2 * 13n) / 10n }); await t2.wait();
    console.log('✓ Conectado al núcleo del Escrow (setOperator).');
  } catch (e) { console.error('✗ No pude conectarlo al núcleo (' + (e.shortMessage || e.message) + '). Dime este mensaje: la función puede llamarse distinto.'); }
})().catch((e) => fallo(e.shortMessage || e.message));
