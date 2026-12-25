#!/usr/bin/env node
// Mocoa — despliega FirstListingRewardV2 (premios en JAG, una vez por cédula: primera publicación, primera venta, primera compra de un "busco X" — $50.000 COP cada uno — y el premio de Navidad de $200.000 COP para quien verifique su cédula el 25-dic-2026) y le da su presupuesto desde la Reserve.
// Ejecutar en ~/mocoa-deploy (usa su .env). Sin --ejecutar: compila, lee precio y saldos, y muestra el plan sin enviar nada.
//   node recompensa.js                                   simulación
//   --retirar 0x..  pausa el módulo de premios anterior (approve de la Reserve a 0)
//   node recompensa.js --ejecutar --presupuesto 20000    (o --presupuesto reserva = mientras haya JAG en la Reserve) despliega y la Reserve aprueba 20.000 JAG de presupuesto
//   node recompensa.js --ejecutar --presupuesto 20000 --nuevo 0x..   retoma con un módulo ya desplegado
// La wallet de compliance del módulo es el deployer: registra la cédula de cada Clubber con registrar-cedula.js.
// Opcional: --minimo 1000  (precio mínimo del anuncio en pesos para que cuente; por defecto 1000)
'use strict';
const fs = require('fs'), path = require('path');
require('dotenv').config();
const { ethers } = require('ethers');
const solc = require('solc');
const args = process.argv.slice(2), EJ = args.includes('--ejecutar');
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const A = (s) => ethers.getAddress(s.toLowerCase());
const D = {
  MARKET: null, // Marketplace v8: se fija abajo (--market 0x.. o deployed-v7.json)
  KYC: A('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8'),
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'), PRICE: A('0x519EB5229868D133450E89E6E0b6A3ae150B1713'),
  RESERVA: A('0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3'), ESCROW: A('0x5149e014810c38883B436F54507C5D839634ffA4'), RETRACT: A((() => { try { { const j = JSON.parse(fs.readFileSync('deployed-retracto.json', 'utf8')); return j.RetractWarranty || j.RetractWarrantyV2; } } catch { return '0xb6B2716347cb836C4E17225498a04caebd43c960'; } })()), DEPLOYER: A('0xAabd0aeBA6249fca5E398073791624EAF881Ef0E'),
};
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
const fmt = (v) => Number(ethers.formatUnits(v, 18)).toLocaleString('es-CO', { maximumFractionDigits: 2 });
(async () => {
  { const mi = args.indexOf('--market'); let m = mi >= 0 ? args[mi + 1] : null;
    if (!m) { try { m = JSON.parse(fs.readFileSync('deployed-v8.json', 'utf8')).ClubberMarketplaceV8; } catch { /* sin archivo */ } }
    if (!m || !ethers.isAddress(m)) fallo('Falta el Marketplace v8: usa --market 0x.. o despliega antes con desplegar-v8.js'); D.MARKET = A(m); }
  if (!process.env.RPC_URL) fallo('Falta RPC_URL en .env');
  const f = [path.join(__dirname, 'FirstListingRewardV2.sol'), path.join('contracts', 'FirstListingRewardV2.sol')].find((x) => fs.existsSync(x));
  if (!f) fallo('No encuentro FirstListingRewardV2.sol');
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'R.sol': { content: fs.readFileSync(f, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 1 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } })));
  (out.errors || []).filter((e) => e.severity === 'error').forEach((e) => console.error(e.formattedMessage));
  if ((out.errors || []).some((e) => e.severity === 'error')) fallo('No compiló');
  const c = out.contracts['R.sol'].FirstListingRewardV2;
  console.log(`Compilado: ${c.evm.deployedBytecode.object.length / 2} bytes`);

  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
  const jag = new ethers.Contract(D.JAG, ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], p);
  const reg = new ethers.Contract(D.PRICE, ['function getJAGPrice() view returns (uint256,uint256,uint256,uint256,uint256)'], p);
  const rate = (await reg.getJAGPrice())[0];
  const copPorJag = Number(rate) / 100;
  if (!(copPorJag >= 10 && copPorJag <= 100000)) fallo('El precio del JAG no es verosímil. NO se despliega.');
  const premio = (5000000n * 10n ** 18n) / rate;
  const saldo = await jag.balanceOf(D.RESERVA);
  const minimo = BigInt(Math.round(Number(val('--minimo') || 1000))) * 100n;
  console.log(`1 JAG = $${copPorJag.toFixed(2)} COP → el premio de $50.000 COP son ${fmt(premio)} JAG por Clubber`);
  console.log(`Reserve: ${fmt(saldo)} JAG · anuncio mínimo que cuenta: $${Number(minimo) / 100} COP`);
  const pres = val('--presupuesto');
  if (pres === 'reserva') console.log(`Presupuesto: toda la disponibilidad de la Reserve ≈ ${Math.floor(Number(saldo) / Number(premio))} premios hoy`);
  else if (pres) console.log(`Presupuesto pedido: ${pres} JAG ≈ ${Math.floor(Number(pres) / (Number(premio) / 1e18))} premios`);
  if (!EJ) { console.log('\nSimulación: no se envió nada. Para desplegar: node recompensa.js --ejecutar --presupuesto <JAG>'); return; }

  if (!pres || (pres !== 'reserva' && !(Number(pres) > 0))) fallo('Falta --presupuesto <JAG>: es el tope total que la Reserve pone a disposición de las recompensas.');
  // --presupuesto reserva: el premio se paga mientras la Reserve tenga JAG (approve ilimitado; se pausa con approve 0).
  const presupuesto = pres === 'reserva' ? ethers.MaxUint256 : ethers.parseUnits(String(pres), 18);
  if (pres !== 'reserva' && presupuesto > saldo) fallo('El presupuesto supera el saldo de la Reserve.');
  if (!process.env.PRIVATE_KEY) fallo('Falta PRIVATE_KEY en .env');
  const dep = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  if (dep.address.toLowerCase() !== D.DEPLOYER.toLowerCase()) fallo(`PRIVATE_KEY (${dep.address}) no es el deployer esperado.`);
  // La llave de la Reserve se busca en .env por su dirección (no se imprime ni se adivina el nombre de la variable).
  const kRes = Object.values(process.env).find((v) => /^0x[0-9a-fA-F]{64}$/.test(v) && new ethers.Wallet(v).address.toLowerCase() === D.RESERVA.toLowerCase());
  if (!kRes) fallo('No encuentro en .env la clave privada de la Reserve (' + D.RESERVA + '). No se despliega nada.');
  const res = new ethers.Wallet(kRes, p);
  const opts = async (w, tx) => ({ type: 0, gasPrice: gp, gasLimit: ((await p.estimateGas({ ...tx, from: w.address })) * 13n) / 10n });

  const ni = args.indexOf('--nuevo'); let addr;
  if (ni >= 0) { addr = A(args[ni + 1] || fallo('Uso: --nuevo 0x<direccion>')); if ((await p.getCode(addr)) === '0x') fallo('No hay contrato en esa dirección.'); console.log('Usando módulo ya desplegado:', addr); }
  else {
    const fab = new ethers.ContractFactory(c.abi, '0x' + c.evm.bytecode.object, dep);
    const dtx = await fab.getDeployTransaction(D.MARKET, D.KYC, D.JAG, D.PRICE, D.RESERVA, minimo, D.DEPLOYER, D.ESCROW, D.RETRACT);
    const m = await dep.sendTransaction({ ...dtx, ...(await opts(dep, dtx)) }); console.log('deploy tx', m.hash);
    addr = (await m.wait()).contractAddress; console.log('FirstListingRewardV2:', addr);
  }
  try { fs.writeFileSync('deployed-recompensa.json', JSON.stringify({ FirstListingReward: addr, version: 2, presupuestoJAG: String(pres), minimoCOP: String(Number(minimo) / 100) }, null, 2)); } catch (e) { console.error('(no se pudo guardar el JSON: ' + e.message + ')'); }
  try {
    if ((await p.getBalance(res.address)) < ethers.parseEther('0.05')) {
      const t = await dep.sendTransaction({ to: res.address, value: ethers.parseEther('0.1'), type: 0, gasPrice: gp, gasLimit: 21000 });
      console.log('Gas para la Reserve (0,1 POL desde el deployer):', t.hash); await t.wait();
    }
    const jr = new ethers.Contract(D.JAG, jag.interface, res);
    const d = await jr.approve.populateTransaction(addr, presupuesto);
    const t2 = await res.sendTransaction({ ...d, ...(await opts(res, d)) }); await t2.wait();
    console.log(pres === 'reserva' ? '✓ La Reserve aprobó su disponibilidad al módulo (ilimitado).' : `✓ La Reserve aprobó ${pres} JAG de presupuesto al módulo.`);
    console.log('  approve vigente:', fmt(await jag.allowance(D.RESERVA, addr)), 'JAG');
    const ret = val('--retirar'); // módulo de premios anterior: su approve pasa a 0 (queda pausado)
    if (ret && ethers.isAddress(ret) && ret.toLowerCase() !== addr.toLowerCase()) {
      const d3 = await jr.approve.populateTransaction(A(ret), 0n);
      const t3 = await res.sendTransaction({ ...d3, ...(await opts(res, d3)) }); await t3.wait();
      console.log('✓ Módulo anterior pausado (approve de la Reserve en 0):', ret);
    }
  } catch (e) { console.error('✗ Falló el approve de la Reserve (' + (e.shortMessage || e.message) + '). Repite con --nuevo ' + addr); }
  console.log('\nDirección del módulo:', addr);
})().catch((e) => fallo(e.shortMessage || e.message));
