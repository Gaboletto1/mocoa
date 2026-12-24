#!/usr/bin/env node
// Mocoa — operaciones de limpieza (Tablero, fila 211). Un solo archivo.
//   node limpieza.js estado                          solo lectura: confirma el estado de todo
//   node limpieza.js claim      [--ejecutar]         cobra los retractHold pendientes (firma el deployer)
//   node limpieza.js barrido    [--ejecutar] [--destino 0x..]
//   node limpieza.js bienvenida [--ejecutar] [--referidor 0x..]
// Sin --ejecutar NO se envía ninguna transacción: solo se lee y se simula.
'use strict';
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { ethers } = require('ethers');

const args = process.argv.slice(2);
const cmd = args[0];
const EJ = args.includes('--ejecutar');
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const A = (s) => ethers.getAddress(s.toLowerCase());

const C = {
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'),
  KYC: A('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8'),
  WM: A('0x85479Ba8C7AA029f8fb4BCD340B37042Fd6e69c4'),
  REFREG: A('0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E'),
  ENTRYPOINT: A('0x0000000071727De22E5E9d8BAf0edAc6f37da032'),
  PAYMASTER: A('0xcf747C5F1A593808D767CEC4345eFC5Eba99c118'),
  CORE: A('0x5149e014810c38883B436F54507C5D839634ffA4'),
};
const CONTRATOS = {
  'JagToken': C.JAG, 'ComplyKYC v2': C.KYC, 'PriceRegistry v2': A('0x519EB5229868D133450E89E6E0b6A3ae150B1713'),
  'BTCVault': A('0xADeA1A66c9150B36D2e54142652fdeda0396E064'),
  'EscrowCoreV7': C.CORE, 'RetractWarranty': A('0xb1126AeadbB6dDefC77648f22d9788b4305df032'),
  'ClubberMarketplace v5': A('0xa87BA25e322D64A3889abA15Feb26e7861716939'),
  'ArbitrationV4': A('0x78DD915731228B8E790DDe6e11AB25032F60F719'),
  'AppealRegistry': A('0x691c5E5c23912919723bE8D46BF0869b0DeB2B0E'),
  'ReferralRegistryV2': C.REFREG, 'SocialFund': A('0xD21A611cDCC22d0b88351Dc771dDCe24F4C00854'),
  'WelcomeModuleV2': C.WM, 'EnvironmentalOracleV2': A('0x4Ec278EebB7D129d227F869AEC5d87b7Bae8E4A8'),
  'DonationGateway': A('0x3Ee80410a10f3139365d2Aef8481D91dFd6593E4'),
  'MotoGo v1': A('0xFc6B34E4AB61efB65552C1182299cd314Ab4951a'),
  'AccountFactory v2': A('0xD35fBE2fa15A86531a79eBBaF08b32392ea32f6a'), 'JagPaymaster': C.PAYMASTER,
};
const W = {
  deployer: A('0xAabd0aeBA6249fca5E398073791624EAF881Ef0E'),
  reserva: A('0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3'),
  treasury: A('0xc1d2dec8439c032ecAfA8499b32332945442a6Cb'),
  clubber: A('0xec6d6A90733A07E5e8c537380ACB328319Db8563'),
};
const ESCROWS = [
  { n: 'EscrowV5 (obsoleto)', a: A('0x9E8d81D731D1dF5B97b2E9bD93C892E21CD896c3'), ids: [0] },
  { n: 'EscrowV6 (obsoleto)', a: A('0xea157609889490c8a1ab2041e21D346e4E089584'), ids: [0, 1] },
];
const PRUEBAS = [
  { n: 'compradora de pruebas', env: 'TEST_PRIVATE_KEY', esperada: A('0xB6E539A090E34C4Bd945554aA2FEBE7F59d4Df70') },
  { n: 'árbitro de pruebas', env: 'ARB_PRIVATE_KEY', esperada: A('0xDdDa62b4523C386279872Feb50f518fEBFB2897C') },
];

const ABI_JAG = ['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)',
  'function transfer(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)'];
const ABI_E = ['function retractHold(uint256) view returns (uint256)', 'function claimRetractHold(uint256)'];
const ABI_WM = ['function canClaim(address) view returns (bool)', 'function claimed(address) view returns (bool)',
  'function welcome(address referrer)', 'function available() view returns (uint256)'];
const ABI_KYC = ['function getLevel(address) view returns (uint8)'];
const ABI_EP = ['function balanceOf(address) view returns (uint256)'];
const ABI_CORE = ['function unallocated() view returns (uint256)'];

if (!process.env.RPC_URL) { console.error('Falta RPC_URL en ~/mocoa-deploy/.env'); process.exit(1); }
const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
async function precioGas() { return BigInt(await p.send('eth_gasPrice', [])) * 115n / 100n; }
// La estación de gas de Polygon falla a menudo: se sobrescribe antes de cualquier llamada.
p.getFeeData = async () => new ethers.FeeData(await precioGas(), null, null);

const jag = new ethers.Contract(C.JAG, ABI_JAG, p);
let DEC = 18;
const fmt = (v) => ethers.formatUnits(v, DEC);
const why = (e) => e.reason || e.shortMessage || e.message;

async function tx(c, m, a = []) {
  const gp = await precioGas();
  const est = await c[m].estimateGas(...a);
  const t = await c[m](...a, { type: 0, gasPrice: gp, gasLimit: est * 13n / 10n });
  console.log('   tx', t.hash);
  const r = await t.wait();
  if (r.status !== 1) throw new Error('transacción revertida');
  return r;
}
async function leerHold(e, id) { try { return await e.retractHold(id); } catch { return null; } }
function firmante(envVar, esperada) {
  const k = process.env[envVar];
  if (!k) throw new Error(`Falta ${envVar} en .env`);
  const w = new ethers.Wallet(k, p);
  if (esperada && w.address !== esperada) throw new Error(`${envVar} deriva ${w.address}, se esperaba ${esperada}`);
  return w;
}

async function estado() {
  console.log('Bloque:', await p.getBlockNumber());
  console.log('\nContratos vivos (código presente):');
  for (const [n, a] of Object.entries(CONTRATOS)) console.log(`  ${(await p.getCode(a)) === '0x' ? 'SIN CÓDIGO' : 'ok        '} ${n}  ${a}`);
  console.log('\nInvariante del núcleo — unallocated():', fmt(await new ethers.Contract(C.CORE, ABI_CORE, p).unallocated().catch(() => 0n)), 'JAG (debe ser 0)');
  console.log('\nSaldos (JAG / POL):');
  const filas = { deployer: W.deployer, reserva: W.reserva, treasury: W.treasury, 'clubber (Gabriel)': W.clubber };
  for (const x of PRUEBAS) filas[x.n] = x.esperada;
  for (const [n, a] of Object.entries(filas)) console.log(`  ${n.padEnd(24)} ${fmt(await jag.balanceOf(a)).padStart(14)} JAG   ${ethers.formatEther(await p.getBalance(a)).padStart(10)} POL`);
  const ep = new ethers.Contract(C.ENTRYPOINT, ABI_EP, p);
  console.log('\nDepósito del JagPaymaster en el EntryPoint:', ethers.formatEther(await ep.balanceOf(C.PAYMASTER)), 'POL');
  const wm = new ethers.Contract(C.WM, ABI_WM, p);
  console.log('Bienvenidas disponibles (available):', String(await wm.available().catch(() => '?')),
    '| approve vigente de la reserva al módulo:', fmt(await jag.allowance(W.reserva, C.WM)), 'JAG');
  console.log('\nretractHold pendientes en contratos obsoletos:');
  for (const t of ESCROWS) {
    const e = new ethers.Contract(t.a, ABI_E, p);
    console.log(`  ${t.n} ${t.a}  saldo JAG del contrato: ${fmt(await jag.balanceOf(t.a))}`);
    for (const id of t.ids) { const h = await leerHold(e, id); console.log(`    id ${id}: ${h === null ? '(sin getter; usar "claim" para simular)' : fmt(h) + ' JAG'}`); }
  }
}

async function claim() {
  const dep = firmante('PRIVATE_KEY', W.deployer);
  console.log('Firmante (vendedor de esas compras):', dep.address, EJ ? '— EJECUTANDO' : '— simulación');
  const antes = await jag.balanceOf(dep.address);
  for (const t of ESCROWS) {
    const e = new ethers.Contract(t.a, ABI_E, dep);
    for (const id of t.ids) {
      const h = await leerHold(e, id);
      process.stdout.write(`${t.n} id ${id}: retractHold=${h === null ? '?' : fmt(h)} … `);
      if (h === 0n) { console.log('nada que cobrar'); continue; }
      try { await e.claimRetractHold.staticCall(id); console.log('cobrable'); }
      catch (x) { console.log('NO cobrable →', why(x)); continue; }
      if (EJ) await tx(e, 'claimRetractHold', [id]);
    }
  }
  if (EJ) console.log('\nJAG recibidos por el deployer:', fmt((await jag.balanceOf(dep.address)) - antes));
  else console.log('\nNada enviado. Para cobrar: node limpieza.js claim --ejecutar');
}

async function barrido() {
  const destino = val('--destino') ? A(val('--destino')) : W.treasury;
  console.log('Destino propuesto:', destino, destino === W.treasury ? '(treasury: el reembolso a Gabriel sale de ahí, así queda un solo movimiento contable)' : '(indicado por ti)');
  console.log(EJ ? '— EJECUTANDO\n' : '— simulación\n');
  for (const x of PRUEBAS) {
    let w;
    try { w = firmante(x.env, x.esperada); } catch (e) { console.log(`${x.n}: OMITIDA — ${e.message}`); continue; }
    const j = await jag.balanceOf(w.address);
    const pol = await p.getBalance(w.address);
    console.log(`${x.n} ${w.address}: ${fmt(j)} JAG, ${ethers.formatEther(pol)} POL`);
    if (!EJ) continue;
    const gp = await precioGas();
    if (j > 0n) {
      if (pol < gp * 80000n) { console.log('   sin POL suficiente para el gas del transfer; fondéala y repite'); continue; }
      await tx(jag.connect(w), 'transfer', [destino, j]);
    }
    const fee = gp * 21000n * 105n / 100n;
    const resto = (await p.getBalance(w.address)) - fee;
    if (resto > 0n) {
      const t = await w.sendTransaction({ to: destino, value: resto, type: 0, gasPrice: gp, gasLimit: 21000 });
      console.log('   POL tx', t.hash); await t.wait();
    }
  }
  if (!EJ) console.log('\nNada enviado. Para barrer: node limpieza.js barrido --ejecutar [--destino 0x..]');
}

async function bienvenida() {
  const envf = path.join(__dirname, '.env.welcome');
  let pk = fs.existsSync(envf) ? (fs.readFileSync(envf, 'utf8').match(/WELCOME_TEST_PRIVATE_KEY=(0x[0-9a-fA-F]{64})/) || [])[1] : null;
  if (!pk) { pk = ethers.Wallet.createRandom().privateKey; fs.writeFileSync(envf, `WELCOME_TEST_PRIVATE_KEY=${pk}\n`, { mode: 0o600 }); console.log('Wallet nueva creada y guardada en .env.welcome'); }
  const w = new ethers.Wallet(pk, p); const yo = w.address;
  const ref = val('--referidor') ? A(val('--referidor')) : W.clubber;
  const wm = new ethers.Contract(C.WM, ABI_WM, w);
  const kyc = new ethers.Contract(C.KYC, ABI_KYC, p);
  const [ya, nivel] = [await wm.claimed(yo), Number(await kyc.getLevel(yo))];
  console.log(`Wallet de prueba: ${yo}\n  referidor a registrar: ${ref}\n  claimed=${ya}  KYC nivel=${nivel}`);
  if (ya) { console.log('Esta wallet ya reclamó: borra .env.welcome para probar con otra sin cadena previa.'); return; }
  if (nivel < 1) { console.log(`\nFalta KYC nivel 1 para ${yo}. Otórgalo con tu método habitual y repite este comando.`); return; }
  console.log('  canClaim =', await wm.canClaim(yo));
  try { await wm.welcome.staticCall(ref); console.log('  simulación de welcome(): OK'); }
  catch (e) { console.log('  simulación de welcome(): REVIERTE →', why(e)); return; }
  if (!EJ) { console.log('\nNada enviado. Para probar: node limpieza.js bienvenida --ejecutar'); return; }
  const antesAllow = await jag.allowance(W.reserva, C.WM);
  if ((await p.getBalance(yo)) < ethers.parseEther('0.12')) {
    const dep = firmante('PRIVATE_KEY', W.deployer);
    const t = await dep.sendTransaction({ to: yo, value: ethers.parseEther('0.2'), type: 0, gasPrice: await precioGas(), gasLimit: 21000 });
    console.log('  fondeo 0.2 POL:', t.hash); await t.wait();
  }
  await tx(wm, 'welcome', [ref]);
  console.log('\nVerificación:');
  console.log('  JAG recibido:', fmt(await jag.balanceOf(yo)), '(esperado 1.0)');
  console.log('  claimed:', await wm.claimed(yo));
  console.log('  approve de la reserva:', fmt(antesAllow), '→', fmt(await jag.allowance(W.reserva, C.WM)), 'JAG (se consume; reponer si baja de ~10)');
  let leido = false;
  for (const f of ['referrerOf', 'getReferrer', 'referrer', 'parentOf']) {
    try { const r = await new ethers.Contract(C.REFREG, [`function ${f}(address) view returns (address)`], p)[f](yo); console.log(`  referidor en ReferralRegistryV2 (${f}):`, r, r === ref ? '✔ coincide' : '✘ NO coincide'); leido = true; break; } catch { /* siguiente nombre */ }
  }
  if (!leido) console.log('  No pude leer el referidor con los nombres comunes: confírmalo en Polygonscan (ReferralRegistryV2, lectura).');
  try { await wm.welcome.staticCall(ref); console.log('  segundo intento: NO revirtió (revisar)'); } catch (e) { console.log('  segundo intento rechazado →', why(e), '(esperado W3)'); }
  console.log('\nLa wallet de prueba no debe pasar a producción: tiene cadena de referidos inventada.');
}

(async () => {
  const mapa = { estado, claim, barrido, bienvenida };
  if (!mapa[cmd]) { console.log('Uso: node limpieza.js <estado|claim|barrido|bienvenida> [--ejecutar] [--destino 0x..] [--referidor 0x..]'); process.exit(1); }
  DEC = Number(await jag.decimals());
  await mapa[cmd]();
})().catch((e) => { console.error('\nERROR:', why(e)); process.exit(1); });
