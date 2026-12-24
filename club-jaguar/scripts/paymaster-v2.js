#!/usr/bin/env node
// Mocoa — despliega JagPaymasterV2 y mueve a él el depósito del paymaster viejo. Ejecutar en ~/mocoa-deploy (usa su .env).
// Sin --ejecutar: compila, lee precios y depósito, y muestra el plan sin enviar nada.
// --ejecutar            despliega V2, retira el depósito del viejo y lo deposita en el nuevo.
// --ejecutar --nuevo 0x retoma solo el traslado del depósito hacia un V2 ya desplegado.
'use strict';
const fs = require('fs'), path = require('path');
require('dotenv').config();
const { ethers } = require('ethers');
const solc = require('solc');
const EJ = process.argv.includes('--ejecutar');
const A = (s) => ethers.getAddress(s.toLowerCase());
const D = {
  EP: A('0x0000000071727De22E5E9d8BAf0edAc6f37da032'), PRICE: A('0x519EB5229868D133450E89E6E0b6A3ae150B1713'),
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'), FEED: A('0xAB594600376Ec9fD91F8e885dADF0CE036862dE0'),
  VIEJO: A('0xcf747C5F1A593808D767CEC4345eFC5Eba99c118'),
};
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
(async () => {
  if (!process.env.RPC_URL) fallo('Falta RPC_URL en .env');
  const f = [path.join(__dirname, 'JagPaymasterV2.sol'), path.join('contracts', 'JagPaymasterV2.sol')].find((x) => fs.existsSync(x));
  if (!f) fallo('No encuentro JagPaymasterV2.sol');
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'P.sol': { content: fs.readFileSync(f, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 1 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } })));
  (out.errors || []).filter((e) => e.severity === 'error').forEach((e) => console.error(e.formattedMessage));
  if ((out.errors || []).some((e) => e.severity === 'error')) fallo('No compiló');
  const c = out.contracts['P.sol'].JagPaymasterV2;
  console.log(`Compilado: ${c.evm.deployedBytecode.object.length / 2} bytes`);

  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
  const ep = new ethers.Contract(D.EP, ['function balanceOf(address) view returns (uint256)'], p);
  const viejo = new ethers.Contract(D.VIEJO, ['function owner() view returns (address)', 'function withdrawFromEntryPoint(address,uint256)'], p);
  const reg = new ethers.Contract(D.PRICE, ['function getJAGPrice() view returns (uint256,uint256,uint256,uint256,uint256)'], p);
  const feed = new ethers.Contract(D.FEED, ['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)'], p);

  const usd8 = (await reg.getJAGPrice())[1];
  const jagUsd = Number(usd8) / 1e8;
  const pol = await feed.latestRoundData();
  const edad = Math.round(Date.now() / 1000 - Number(pol[3]));
  const polUsd = Number(pol[1]) / 1e8;
  console.log(`JAG = $${jagUsd.toFixed(4)} · POL = $${polUsd.toFixed(4)} (feed de hace ${edad} s)`);
  if (!(jagUsd >= 0.001 && jagUsd <= 100)) fallo('El precio del JAG no es verosímil. NO se despliega.');
  if (edad > 3600) fallo('El feed POL/USD tiene más de 1 hora: el paymaster rechazaría todas las operaciones.');
  console.log(`Cobro estimado: 2,4 POL de gas ≈ ${(2.4 * polUsd / jagUsd).toFixed(2)} JAG`);
  const dep = await ep.balanceOf(D.VIEJO), owner = await viejo.owner();
  console.log(`Depósito del paymaster viejo: ${ethers.formatEther(dep)} POL · dueño: ${owner}`);
  if (!EJ) { console.log('\nSimulación: no se envió nada. Usa --ejecutar para desplegar y trasladar el depósito.'); return; }

  if (!process.env.PRIVATE_KEY) fallo('Falta PRIVATE_KEY en .env');
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  if (w.address.toLowerCase() !== owner.toLowerCase()) fallo(`Tu PRIVATE_KEY (${w.address}) no es el dueño del paymaster viejo (${owner}).`);
  const opts = async (tx) => ({ type: 0, gasPrice: gp, gasLimit: ((await p.estimateGas({ ...tx, from: w.address })) * 13n) / 10n });
  const ni = process.argv.indexOf('--nuevo');
  let addr;
  if (ni >= 0) { addr = A(process.argv[ni + 1] || fallo('Uso: --nuevo 0x<direccion del V2>')); if ((await p.getCode(addr)) === '0x') fallo('No hay contrato en esa dirección.'); console.log('Usando V2 ya desplegado:', addr); }
  else {
    const fab = new ethers.ContractFactory(c.abi, '0x' + c.evm.bytecode.object, w);
    const dtx = await fab.getDeployTransaction(D.EP, D.PRICE, D.JAG, D.FEED);
    const m = await w.sendTransaction({ ...dtx, ...(await opts(dtx)) });
    console.log('deploy tx', m.hash); const rc = await m.wait(); addr = rc.contractAddress;
    console.log('JagPaymasterV2:', addr);
  }
  try { fs.writeFileSync('deployed-paymaster-v2.json', JSON.stringify({ JagPaymasterV2: addr }, null, 2)); } catch (e) { console.error('(no se pudo guardar el JSON: ' + e.message + ')'); }
  try {
    const actual = await ep.balanceOf(D.VIEJO);
    if (actual > 0n) {
      const vw = new ethers.Contract(D.VIEJO, viejo.interface, w);
      const d1 = await vw.withdrawFromEntryPoint.populateTransaction(w.address, actual);
      const t1 = await w.sendTransaction({ ...d1, ...(await opts(d1)) }); await t1.wait();
      console.log(`✓ Retirados ${ethers.formatEther(actual)} POL del paymaster viejo.`);
    }
    const nw = new ethers.Contract(addr, ['function depositToEntryPoint() payable'], w);
    const mi = process.argv.indexOf('--monto'); // si el retiro ya se hizo en un intento anterior: --monto <POL a depositar>
    const aDepositar = dep > 0n ? dep : (mi >= 0 ? ethers.parseEther(process.argv[mi + 1] || '0') : 0n);
    if (aDepositar === 0n) { console.log('Nada que depositar (el viejo ya está en 0). Si ya retiraste, repite con --monto <POL>.'); console.log('\nNueva dirección del paymaster:', addr); return; }
    const d2 = await nw.depositToEntryPoint.populateTransaction({ value: aDepositar });
    const t2 = await w.sendTransaction({ ...d2, ...(await opts(d2)) }); await t2.wait();
    console.log(`✓ Depositados ${ethers.formatEther(aDepositar)} POL en el paymaster nuevo.`);
  } catch (e) { console.error('✗ Falló el traslado del depósito (' + (e.shortMessage || e.message) + '). Repite con: node paymaster-v2.js --ejecutar --nuevo ' + addr); }
  console.log('\nNueva dirección del paymaster:', addr);
})().catch((e) => fallo(e.shortMessage || e.message));
