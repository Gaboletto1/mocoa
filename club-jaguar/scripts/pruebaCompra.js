#!/usr/bin/env node
// Mocoa — compra de prueba de punta a punta contra el marketplace v8 (verifica transacción, split de comisiones y referidos).
//   node pruebaCompra.js              solo lee y muestra el plan; no envía nada
//   node pruebaCompra.js --ejecutar   lo ejecuta (firman tus billeteras de .env)
//   --anuncio N                        reutiliza el anuncio N en vez de crear otro
// Vendedor: deployer (PRIVATE_KEY). Comprador: compradora de pruebas 0xB6E5…Df70 (TEST_PRIVATE_KEY). Es un SERVICIO de $10.000 COP.
// Mueve fondos solo entre tus propias billeteras: POL (gas) y JAG del deployer a la compradora; la compra paga comisiones reales.
// Si el gas supera --max-gwei (350) no envía nada.
'use strict';
const path = require('path'), fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { ethers } = require('ethers');
const EJ = process.argv.includes('--ejecutar');
const A = (s) => ethers.getAddress(s.toLowerCase());
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };
const j = (n) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8')); } catch { return {}; } };
const C = {
  MARKET: A(j('deployed-v8.json').ClubberMarketplaceV8 || '0x9781AD6C1993dA6fe7b68457F5b30Baf501646B6'),
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'), KYC: A('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8'),
  ESCROW: A('0x5149e014810c38883B436F54507C5D839634ffA4'), REF: A('0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E'),
  PRICE: A('0x519EB5229868D133450E89E6E0b6A3ae150B1713'), TREASURY: A('0xc1d2dec8439c032ecAfA8499b32332945442a6Cb'),
  SOCIAL: A('0xD21A611cDCC22d0b88351Dc771dDCe24F4C00854'),
};
const COMPRADORA = A('0xB6E539A090E34C4Bd945554aA2FEBE7F59d4Df70');
const PRECIO_CENTS = 1_000_000n, FEE_ARB_BPS = 300n, ENTREGA = 604800n; // $10.000 COP, arbitraje 3 %
const E = ethers, f = (v) => Number(E.formatEther(v)).toFixed(4);
const mk = new E.Interface([
  'function createListing(uint256,uint8,uint8,uint8,uint256,bool,uint256,string) returns (uint256)',
  'function purchase(uint256,uint256,uint256,uint256) returns (uint256)', 'function confirmReceipt(uint256)',
  'function listingCount() view returns (uint256)', 'function quote(uint256) view returns (uint256)',
  'event PurchaseCreated(uint256 indexed purchaseId, uint256 indexed listingId, address indexed buyer, uint256 escrowTxId, uint256 priceJAG)']);
const ERC = ['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)', 'function approve(address,uint256) returns (bool)'];
const ESC = ['function getCore(uint256) view returns (address,address,address,uint256,uint256,uint256,uint256,uint256,uint8,uint8)', 'function unallocated() view returns (uint256)'];

console.log('pruebaCompra v4 (fondeo 2,7M de gas · approve único · entrega marcada)');
(async () => {
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY || !process.env.TEST_PRIVATE_KEY) fallo('Faltan RPC_URL, PRIVATE_KEY o TEST_PRIVATE_KEY en .env');
  const p = new E.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const crudo = BigInt(await p.send('eth_gasPrice', [])), gp = (crudo * 115n) / 100n;
  p.getFeeData = async () => new E.FeeData(gp, null, null);
  const gi = process.argv.indexOf('--max-gwei'), tope = BigInt(Math.round(Number(gi >= 0 ? process.argv[gi + 1] : 350))) * 10n ** 9n;
  if (EJ && crudo > tope) fallo('El gas está por encima del tope. No se envió nada.');
  const seller = new E.Wallet(process.env.PRIVATE_KEY, p), buyer = new E.Wallet(process.env.TEST_PRIVATE_KEY, p);
  if (buyer.address !== COMPRADORA) fallo('TEST_PRIVATE_KEY no es la compradora 0xB6E5…Df70. No se envió nada.');
  const jag = new E.Contract(C.JAG, ERC, p), esc = new E.Contract(C.ESCROW, ESC, p);
  const kyc = new E.Contract(C.KYC, ['function getLevel(address) view returns (uint8)'], p);
  const ref = new E.Contract(C.REF, ['function chainCostFor(address,uint256) view returns (uint256)'], p);
  const pr = new E.Contract(C.PRICE, ['function getJAGPrice() view returns (uint256,uint256,uint256,uint256,uint256)'], p);
  const m = new E.Contract(C.MARKET, mk, p);

  const [ks, kb] = [Number(await kyc.getLevel(seller.address)), Number(await kyc.getLevel(buyer.address))];
  console.log(`Gas ${E.formatUnits(crudo, 'gwei')} gwei · KYC vendedor (deployer) ${ks}, compradora ${kb}`);
  if (ks < 1 || kb < 1) fallo('Falta KYC nivel 1 en ' + (ks < 1 ? 'el deployer' : 'la compradora') + '. No se envió nada.');
  const rate = (await pr.getJAGPrice())[0], precio = (PRECIO_CENTS * 10n ** 18n + rate - 1n) / rate; // el contrato redondea hacia arriba
  const fee = (precio * FEE_ARB_BPS) / 10000n, refc = await ref.chainCostFor(buyer.address, precio), total = precio + fee + refc;
  console.log(`Servicio $10.000 COP = ${f(precio)} JAG · arbitraje 3 % ${f(fee)} · referidos (cadena de la compradora) ${f(refc)} → la compradora paga ${f(total)} JAG`);
  const polC = await p.getBalance(buyer.address), jagC = await jag.balanceOf(buyer.address), jagV = await jag.balanceOf(seller.address);
  // compra (≈1,35M de gas con margen) + confirmación + approve: el nodo exige el gas máximo disponible antes de enviar
  const polNec = 2_700_000n * gp, jagNec = total + E.parseEther('1');
  const envPOL = polC < polNec ? polNec - polC : 0n, envJAG = jagC < jagNec ? jagNec - jagC : 0n;
  console.log(`Compradora: ${f(polC)} POL, ${f(jagC)} JAG → ${envPOL ? 'recibe ' + f(envPOL) + ' POL del deployer' : 'tiene POL suficiente'}; ${envJAG ? 'recibe ' + f(envJAG) + ' JAG del deployer' : 'tiene JAG suficiente'}`);
  if (envJAG > jagV) fallo('El deployer no tiene JAG suficiente para fondear la compra.');
  if (!EJ) { console.log('\nSimulación: no se envió nada. Usa --ejecutar para correr la compra.'); return; }

  const snap = async () => ({ t: await jag.balanceOf(C.TREASURY), s: await jag.balanceOf(C.SOCIAL), v: await jag.balanceOf(seller.address), b: await jag.balanceOf(buyer.address) });
  const tx = async (x, n) => { const r = await (await x).wait(); console.log('  ✓', n, r.hash || r.transactionHash); return r; };
  if (envPOL) await tx(seller.sendTransaction({ to: buyer.address, value: envPOL, type: 0, gasPrice: gp, gasLimit: 21000 }), 'POL al comprador');
  if (envJAG) await tx(jag.connect(seller).transfer(buyer.address, envJAG), 'JAG al comprador');
  const antes = await snap();
  const ai = process.argv.indexOf('--anuncio');
  let lid = ai >= 0 ? BigInt(process.argv[ai + 1]) : await m.listingCount();
  if (ai < 0) await tx(m.connect(seller).createListing(PRECIO_CENTS, 1, 5, 3, 0, false, 1, 'ipfs://prueba-compra-split', { gasLimit: 400000n }), 'anuncio de prueba (servicio)');
  if ((await new E.Contract(C.JAG, ['function allowance(address,address) view returns (uint256)'], p).allowance(buyer.address, C.MARKET)) < total) await tx(jag.connect(buyer).approve(C.MARKET, (total * 101n) / 100n), 'approve (con 1 % de margen)'); else console.log('  · approve ya vigente, no se repite');
  const args = [lid, FEE_ARB_BPS, ENTREGA, (precio * 105n) / 100n];
  let gas;
  try { gas = await m.connect(buyer).purchase.estimateGas(...args, { gasLimit: 6_000_000n }); }
  catch (e) { console.log('\n✗ La compra revierte en simulación. Razón:', e.reason || '(sin texto)', '· dato:', e.data || e.info?.error?.data || '(vacío)', '·', e.shortMessage || e.message); console.log('  No se envió la compra.'); process.exit(1); }
  console.log('  gas estimado de la compra:', gas.toString());
  const r = await tx(m.connect(buyer).purchase(...args, { gasLimit: (gas * 115n) / 100n }), 'compra');
  const ev = r.logs.map((l) => { try { return mk.parseLog(l); } catch { return null; } }).find((x) => x && x.name === 'PurchaseCreated');
  if (!ev) fallo('No encontré el evento PurchaseCreated.');
  const pid = ev.args.purchaseId, txId = ev.args.escrowTxId;
  const c = await esc.getCore(txId);
  console.log(`\nEscrow tx ${txId}: monto ${f(c[3])} · al vendedor ${f(c[4])} · protocolo ${f(c[5])} · social ${f(c[6])} · arbitraje ${f(c[7])} · estado ${c[8]}`);
  const escW = new E.Contract(C.ESCROW, ['function markDelivered(uint256)'], seller);
  await tx(escW.markDelivered(txId, { gasLimit: 300000n }), 'entrega marcada por el vendedor');
  const gc = await m.connect(buyer).confirmReceipt.estimateGas(pid, { gasLimit: 6_000_000n });
  console.log('  gas estimado de la confirmación:', gc.toString());
  await tx(m.connect(buyer).confirmReceipt(pid, { gasLimit: (gc * 12n) / 10n }), 'confirmación de recibido');
  const c2 = await esc.getCore(txId), des = await snap();
  console.log(`Estado final del Escrow: ${c2[8]} · unallocated() = ${f(await esc.unallocated())} (debe ser 0)`);
  console.log(`\nVariación de saldos en JAG:\n  Treasury   ${f(des.t - antes.t)}  (esperado ${f(c[5])})\n  SocialFund ${f(des.s - antes.s)}  (esperado ${f(c[6])})\n  Vendedor   ${f(des.v - antes.v)}  (esperado ${f(c[4])})\n  Compradora ${f(des.b - antes.b)}`);
  console.log(`Comprobación: protocolo+social = ${f(c[5] + c[6])} = ${(Number(c[5] + c[6]) / Number(c[3]) * 100).toFixed(2)} % del monto; social/protocolo = ${(Number(c[6]) / Number(c[5] + c[6]) * 100).toFixed(1)} % (debe ser 25 %).`);
})().catch((e) => fallo(e.shortMessage || e.message));
