import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'V8.sol': { content: fs.readFileSync('../contracts/ClubberMarketplaceV8.sol','utf8') }, 'M.sol': { content: fs.readFileSync('./Mocks8.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('ClubberMarketplaceV8 bytes:', o.contracts['V8.sol'].ClubberMarketplaceV8.evm.deployedBytecode.object.length/2, '(limite 24576)');
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [U,SELL,BUY,BUY2] = [1,2,3,4].map(A); let T = 1_800_000_000n;
const blk = () => ({ header:{ timestamp:T, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n }});
const dep = async (n,a=[]) => { const r = await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: U, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy '+n+': '+r.execResult.exceptionError.error); return r.createdAddress; };
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) { let w='?'; try { w = ethers.AbiCoder.defaultAbiCoder().decode(['string'],'0x'+bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch {} return { revert:true, why:w }; }
  return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const E18 = 10n**18n, SCALE = 10n**6n;
const jag = await dep('MJag'), kyc = await dep('MKyc'), ref = await dep('MRef'), price = await dep('MPrice'), hold = await dep('MHold');
const esc = await dep('MEscrow',[S(jag),S(ref)]);
const mk = await dep('ClubberMarketplaceV8',[S(esc),S(kyc),S(jag),S(ref),S(hold),S(price),SCALE]);
const rate = (copPerJag) => BigInt(Math.round(copPerJag*100)) * SCALE;           // centavos por JAG × escala
const esperado = (cents, r) => (cents*SCALE*E18 + r - 1n) / r;
await call('MPrice',price,U,'set',[rate(147.15)]);
await call('MJag',jag,U,'mint',[S(BUY), 10_000n*E18]); await call('MJag',jag,U,'mint',[S(BUY2), 10_000n*E18]);
await call('MJag',jag,BUY,'approve',[S(mk), 10_000n*E18]); await call('MJag',jag,BUY2,'approve',[S(mk), 10_000n*E18]);
const PESOS20K = 2_000_000n; // $20.000 COP en centavos
const crear = (c=PESOS20K, n=1) => call('ClubberMarketplaceV8',mk,SELL,'createListing',[c,1,0,0,0,false,n,'ipfs://x']);
t('cantidad 0 rechazada (M14)', (await crear(PESOS20K,0)).why==='M14');
t('cantidad sobre el tope rechazada (M14)', (await crear(PESOS20K,10001)).why==='M14');
t('precio 0 rechazado (M1)', (await crear(0n)).why==='M1');
t('crear anuncio en pesos', (await crear()).ok && (await call('ClubberMarketplaceV8',mk,U,'listingCount')).ret[0]===1n);
const q = (await call('ClubberMarketplaceV8',mk,U,'quote',[0])).ret[0];
t(`quote = $20.000 / 147,15 = ${ethers.formatEther(q)} JAG`, q === esperado(PESOS20K, rate(147.15)));
t('tope del comprador por debajo del precio rechazado (M12)', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[0,300,604800,q-1n])).why==='M12');
const b0 = (await call('MJag',jag,U,'balanceOf',[S(BUY)])).ret[0];
t('compra con tope exacto', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[0,300,604800,q])).ok);
const b1 = (await call('MJag',jag,U,'balanceOf',[S(BUY)])).ret[0];
const feeArb = q*300n/10000n, refc = q/100n;
t('se cobró precio + arbitraje + referidos, ni un wei más', b0-b1 === q+feeArb+refc);
t('el Escrow recibió exactamente el precio calculado al comprar', (await call('MEscrow',esc,U,'lastAmount')).ret[0] === q);
t('el marketplace no retiene JAG', (await call('MJag',jag,U,'balanceOf',[S(mk)])).ret[0] === 0n);
t('la compra guarda el precio cobrado', (await call('ClubberMarketplaceV8',mk,U,'purchases',[0])).ret[4] === q);
t('setTerms recibió el arbitraje proporcional', (await call('MHold',hold,U,'lastArb')).ret[0] === feeArb);
t('segunda compra del mismo anuncio rechazada (M6)', (await call('ClubberMarketplaceV8',mk,BUY2,'purchase',[0,300,604800,q*2n])).why==='M6');
// el precio sigue a la tasa AL COMPRAR: JAG sube 10 % en pesos, el mismo anuncio cuesta ~9 % menos JAG
await crear(); await crear(); await crear();
await call('MPrice',price,U,'set',[rate(147.15*1.10)]);
const q2 = (await call('ClubberMarketplaceV8',mk,U,'quote',[1])).ret[0];
t('si JAG sube 10 % frente al peso, el mismo anuncio cuesta menos JAG', q2 < q && q2 === esperado(PESOS20K, rate(147.15*1.10)));
t('compra con la tasa nueva cobra el precio nuevo', (await call('ClubberMarketplaceV8',mk,BUY2,'purchase',[1,300,604800,q2])).ok && (await call('MEscrow',esc,U,'lastAmount')).ret[0] === q2);
// banda del ancla: salto de +50 % se rechaza
await call('MPrice',price,U,'set',[rate(147.15*1.50)]);
t('salto de tasa fuera de la banda del 20 % rechazado (M11)', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[2,300,604800,10n**30n])).why==='M11');
// pasado un dia, el ancla puede renovarse con una tasa dentro de la banda de la anterior (la primera compra anclo 147,15)
await call('MPrice',price,U,'set',[rate(147.15*1.19)]);
t('dentro de la banda (+19 %) se acepta', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[2,300,604800,10n**30n])).ok);
T += 86401n; await call('MPrice',price,U,'set',[rate(147.15*1.35)]);
t('tras un dia sin renovar, +35 % sigue rechazado (la banda es del ancla, no se desliza)', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[3,300,604800,10n**30n])).why==='M11');
await call('MPrice',price,U,'set',[rate(147.15*1.37)]);
t('tras 1 dia fuera de banda, cualquiera puede re-anclar', (await call('ClubberMarketplaceV8',mk,BUY2,'reanchor')).ok);
t('re-anclar de nuevo de inmediato rechazado (M13)', (await call('ClubberMarketplaceV8',mk,BUY2,'reanchor')).why==='M13');
t('con el ancla nueva la compra a +37 % se acepta', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[3,300,604800,10n**30n])).ok);
await call('MPrice',price,U,'set',[0n]);
t('tasa cero rechazada (M10)', (await call('ClubberMarketplaceV8',mk,U,'quote',[0])).why==='M10');
await call('MPrice',price,U,'set',[rate(147.15)]);
await crear(); await call('MKyc',kyc,U,'setDeny',[true]);
t('comprador sin KYC rechazado (M2)', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[4,300,604800,10n**30n])).why==='M2');
await call('MKyc',kyc,U,'setDeny',[false]);
t('solo el vendedor cancela su anuncio (M5)', (await call('ClubberMarketplaceV8',mk,BUY,'cancelListing',[4])).why==='M5' && (await call('ClubberMarketplaceV8',mk,SELL,'cancelListing',[4])).ok);
t('claimItem antes de confirmar rechazado (MD)', (await call('ClubberMarketplaceV8',mk,BUY,'claimItem',[0])).why==='MD');
await call('MEscrow',esc,U,'setStatus',[2]);
t('claimItem tras confirmar entrega el ERC-1155', (await call('ClubberMarketplaceV8',mk,BUY,'claimItem',[0])).ok && (await call('ClubberMarketplaceV8',mk,U,'balanceOf',[0,S(BUY)])).ret[0]===1n);
// ---- cantidad (stock) ----
await call('MPrice',price,U,'set',[rate(147.15*1.37)]); await call('MJag',jag,U,'mint',[S(BUY), 100_000n*E18]); await call('MJag',jag,BUY,'approve',[S(mk), 10n**30n]);
const L3 = Number((await call('ClubberMarketplaceV8',mk,U,'listingCount')).ret[0]); await crear(PESOS20K,3); // un anuncio con 3 unidades
const P0 = Number((await call('ClubberMarketplaceV8',mk,U,'purchaseCount')).ret[0]);
const buy = (who,id) => call('ClubberMarketplaceV8',mk,who,'purchase',[id,300,604800,10n**30n]);
t('1.ª unidad: el anuncio sigue activo con 2 en stock', (await buy(BUY,L3)).ok && (await call('ClubberMarketplaceV8',mk,U,'listings',[L3])).ret[7]===true && (await call('ClubberMarketplaceV8',mk,U,'listings',[L3])).ret[8]===2n);
t('la misma persona puede comprar otra unidad', (await buy(BUY,L3)).ok);
t('otro comprador toma la última y el anuncio se cierra', (await buy(BUY2,L3)).ok && (await call('ClubberMarketplaceV8',mk,U,'listings',[L3])).ret[7]===false && (await call('ClubberMarketplaceV8',mk,U,'listings',[L3])).ret[8]===0n);
t('sin stock no se puede comprar (M6)', (await buy(BUY,L3)).why==='M6');
t('cada compra tiene su propio registro y Escrow', (await call('ClubberMarketplaceV8',mk,U,'purchaseCount')).ret[0]===BigInt(P0+3) && (await call('ClubberMarketplaceV8',mk,U,'purchases',[P0+1])).ret[0]===BigInt(L3) && (await call('ClubberMarketplaceV8',mk,U,'purchases',[P0+2])).ret[1]===S(BUY2));
t('el comprador confirma cada compra por separado; otro no puede (MA)', (await call('ClubberMarketplaceV8',mk,BUY2,'confirmReceipt',[P0])).why==='MA' && (await call('ClubberMarketplaceV8',mk,BUY,'confirmReceipt',[P0])).ok);
await call('MEscrow',esc,U,'setStatus',[2]);
t('cada unidad comprada se reclama como su propio ítem', (await call('ClubberMarketplaceV8',mk,BUY,'claimItem',[P0+1])).ok && (await call('ClubberMarketplaceV8',mk,U,'balanceOf',[P0+1,S(BUY)])).ret[0]===1n && (await call('ClubberMarketplaceV8',mk,U,'balanceOf',[P0,S(BUY)])).ret[0]===0n);
t('el ítem de otra persona no se reclama (MA)', (await call('ClubberMarketplaceV8',mk,BUY,'claimItem',[P0+2])).why==='MA');
const L4 = Number((await call('ClubberMarketplaceV8',mk,U,'listingCount')).ret[0]); await crear(PESOS20K,5); await buy(BUY,L4);
t('cancelar con stock restante cierra el anuncio y la compra ya hecha sigue viva', (await call('ClubberMarketplaceV8',mk,SELL,'cancelListing',[L4])).ok && (await buy(BUY2,L4)).why==='M6' && (await call('ClubberMarketplaceV8',mk,BUY,'confirmReceipt',[P0+3])).ok);
t('uri de una compra devuelve los metadatos del anuncio', (await call('ClubberMarketplaceV8',mk,U,'uri',[P0])).ret[0]==='ipfs://x');
// ---- editar / pausar / reponer ----
const L5 = Number((await call('ClubberMarketplaceV8',mk,U,'listingCount')).ret[0]); await crear(PESOS20K,2);
const upd = (who,id,price,stock,uri,act) => call('ClubberMarketplaceV8',mk,who,'updateListing',[id,price,stock,uri,act]);
t('solo el vendedor edita (M5)', (await upd(BUY,L5,PESOS20K,2,'ipfs://x',true)).why==='M5');
t('precio 0 rechazado al editar (M1)', (await upd(SELL,L5,0n,2,'ipfs://x',true)).why==='M1');
t('cantidad sobre el tope rechazada al editar (M14)', (await upd(SELL,L5,PESOS20K,10001,'ipfs://x',true)).why==='M14');
t('activo con 0 unidades rechazado (M15)', (await upd(SELL,L5,PESOS20K,0,'ipfs://x',true)).why==='M15');
const qa = (await call('ClubberMarketplaceV8',mk,U,'quote',[L5])).ret[0];
t('editar el precio cambia lo que se cobra', (await upd(SELL,L5,PESOS20K*2n,2,'ipfs://nuevo',true)).ok && (await call('ClubberMarketplaceV8',mk,U,'quote',[L5])).ret[0] > qa*19n/10n);
t('el tope del comprador lo protege de un precio editado (M12)', (await call('ClubberMarketplaceV8',mk,BUY,'purchase',[L5,300,604800,qa])).why==='M12');
t('pausar impide comprar (M6)', (await upd(SELL,L5,PESOS20K,2,'ipfs://nuevo',false)).ok && (await buy(BUY,L5)).why==='M6');
t('reanudar permite comprar de nuevo', (await upd(SELL,L5,PESOS20K,2,'ipfs://nuevo',true)).ok && (await buy(BUY,L5)).ok);
t('un anuncio agotado se repone y vuelve a venderse', (await buy(BUY2,L5)).ok && (await buy(BUY,L5)).why==='M6' && (await upd(SELL,L5,PESOS20K,5,'ipfs://nuevo',true)).ok && (await buy(BUY,L5)).ok && (await call('ClubberMarketplaceV8',mk,U,'listings',[L5])).ret[8]===4n);
t('los metadatos editados se ven en el anuncio', (await call('ClubberMarketplaceV8',mk,U,'listings',[L5])).ret[9]==='ipfs://nuevo');

// ================= ANUNCIOS DE COMPRA ("busco X") =================
const M8 = 'ClubberMarketplaceV8';
const CARL = A(5), DAN = A(6);
const NR = (o={}) => [{ priceCOPCents: PESOS20K, kycLevelRequired: 1, category: 0, condition: 0, extendedWarrantyDays: 0, feeArbitrationBPS: 300, deliverySeconds: 604800, validitySeconds: 7*86400, metadataURI: 'ipfs://busco', ...o }];
const mkReq = (who,o) => call(M8,mk,who,'createRequest',NR(o));
const getR = async id => (await call(M8,mk,U,'getRequest',[id])).ret[0];
const jb = async a => (await call('MJag',jag,U,'balanceOf',[S(a)])).ret[0];
await call('MPrice',price,U,'set',[rate(147.15)]); T += 2n*86400n; await call(M8,mk,BUY,'reanchor').catch(()=>{});
// refrescar ancla para que la tasa actual sea la base (la banda es del ancla)
const anchor = (await call(M8,mk,U,'anchorRate')).ret[0];
await call('MJag',jag,U,'mint',[S(BUY), 100_000n*E18]); await call('MJag',jag,BUY,'approve',[S(mk), 10n**30n]);
await call('MJag',jag,U,'mint',[S(BUY2), 100_000n*E18]); await call('MJag',jag,BUY2,'approve',[S(mk), 10n**30n]);
const rNow = (await call('MPrice',price,U,'p')).ret[0];
const price1 = esperado(PESOS20K, rNow), fee1 = price1*300n/10000n, ref1 = price1/100n, tot1 = price1+fee1+ref1, dep1 = tot1*125n/100n;
t('quoteRequest = (precio + arbitraje + referidos) × 1,25', (await call(M8,mk,U,'quoteRequest',[S(BUY),PESOS20K,300])).ret[0] === dep1);
// validaciones al publicar
t('precio 0 rechazado (M1)', (await mkReq(BUY,{priceCOPCents:0n})).why==='M1');
t('condición inválida para un bien (M4)', (await mkReq(BUY,{condition:3})).why==='M4');
t('un servicio exige condición "no aplica" (M3)', (await mkReq(BUY,{category:5,condition:0})).why==='M3');
t('vigencia menor a 1 hora rechazada (B1)', (await mkReq(BUY,{validitySeconds:3599})).why==='B1');
t('vigencia mayor a 30 días rechazada (B1)', (await mkReq(BUY,{validitySeconds:30*86400+1})).why==='B1');
t('arbitraje sobre 100 % rechazado (B2)', (await mkReq(BUY,{feeArbitrationBPS:10001})).why==='B2');
t('plazo de entrega 0 rechazado (B3)', (await mkReq(BUY,{deliverySeconds:0})).why==='B3');
await call('MKyc',kyc,U,'setDenyFor',[S(BUY),true]);
t('sin KYC no se puede publicar un "busco" (M2)', (await mkReq(BUY)).why==='M2');
await call('MKyc',kyc,U,'setDenyFor',[S(BUY),false]);
const jb0 = await jb(BUY), mk0 = await jb(mk);
t('publicar un "busco" bloquea el depósito en el contrato', (await mkReq(BUY)).ok && jb0-(await jb(BUY))===dep1 && (await jb(mk))-mk0===dep1);
const rq = await getR(0);
t('el anuncio de compra guarda lo publicado', rq.buyer===S(BUY) && rq.priceCOPCents===PESOS20K && rq.deposit===dep1 && rq.status===0n && rq.metadataURI==='ipfs://busco' && rq.expiresAt===T+7n*86400n);
t('requestCount = 1', (await call(M8,mk,U,'requestCount')).ret[0]===1n);
// sin approve suficiente
await call('MJag',jag,BUY2,'approve',[S(mk), dep1-1n]);
t('sin approve suficiente no se publica (revierte)', (await mkReq(BUY2)).revert===true);
await call('MJag',jag,BUY2,'approve',[S(mk), 10n**30n]);
// aceptar: validaciones
t('el comprador no acepta su propio anuncio (B6)', (await call(M8,mk,BUY,'acceptRequest',[0])).why==='B6');
await call('MKyc',kyc,U,'setDenyFor',[S(SELL),true]);
t('un vendedor sin KYC no acepta (M2)', (await call(M8,mk,SELL,'acceptRequest',[0])).why==='M2');
await call('MKyc',kyc,U,'setDenyFor',[S(SELL),false]);
t('anuncio inexistente revierte', (await call(M8,mk,SELL,'acceptRequest',[77])).revert===true);
// aceptar: ok, con excedente devuelto
const pc0 = Number((await call(M8,mk,U,'purchaseCount')).ret[0]), lc0 = Number((await call(M8,mk,U,'listingCount')).ret[0]);
const bj1 = await jb(BUY), mk1 = await jb(mk);
t('un vendedor acepta: se crea la compra', (await call(M8,mk,SELL,'acceptRequest',[0])).ok && Number((await call(M8,mk,U,'purchaseCount')).ret[0])===pc0+1);
const pur = (await call(M8,mk,U,'purchases',[pc0])).ret;
t('la compra apunta al comprador, al Escrow nuevo y al precio en JAG', pur[1]===S(BUY) && pur[4]===price1 && pur[3]===false);
t('el Escrow recibió el vendedor, el comprador, el arbitraje y el plazo publicados', (await call('MEscrow',esc,U,'lastSeller')).ret[0]===S(SELL) && (await call('MEscrow',esc,U,'lastOnBehalf')).ret[0]===S(BUY) && (await call('MEscrow',esc,U,'lastAmount')).ret[0]===price1 && (await call('MEscrow',esc,U,'lastBps')).ret[0]===300n && (await call('MEscrow',esc,U,'lastDelivery')).ret[0]===604800n);
t('el módulo de retracto recibió condición, retracto del bien y arbitraje', (await call('MHold',hold,U,'lastCond')).ret[0]===0n && (await call('MHold',hold,U,'lastRetract')).ret[0]===true && (await call('MHold',hold,U,'lastArb')).ret[0]===fee1);
t('el excedente del depósito volvió al comprador (ni un wei de más ni de menos)', (await jb(BUY))-bj1===dep1-tot1 && mk1-(await jb(mk))===dep1);
t('el contrato queda sin JAG tras aceptar', (await jb(mk))===mk0);
const rq1 = await getR(0);
t('el anuncio queda Aceptado con vendedor y compra', rq1.status===1n && rq1.seller===S(SELL) && rq1.purchaseId===BigInt(pc0));
t('se creó exactamente un anuncio fantasma', Number((await call(M8,mk,U,'listingCount')).ret[0])===lc0+1);
const gl = (await call(M8,mk,U,'listings',[lc0])).ret;
t('anuncio fantasma: vendedor, precio, inactivo y sin stock', gl[0]===S(SELL) && gl[1]===PESOS20K && gl[7]===false && gl[8]===0n && (await call(M8,mk,U,'requestOfListing',[lc0])).ret[0]===1n);
t('un anuncio normal no es de un "busco" (requestOfListing = 0)', (await call(M8,mk,U,'requestOfListing',[0])).ret[0]===0n);
t('el anuncio fantasma no se puede editar ni reactivar (B8)', (await call(M8,mk,SELL,'updateListing',[lc0,PESOS20K,5,'ipfs://x',true])).why==='B8');
t('ni comprar (M6)', (await call(M8,mk,BUY2,'purchase',[lc0,300,604800,10n**30n])).why==='M6');
t('no se acepta dos veces (B4)', (await call(M8,mk,SELL,'acceptRequest',[0])).why==='B4');
t('un anuncio aceptado no se cancela (B4)', (await call(M8,mk,BUY,'cancelRequest',[0])).why==='B4');
t('uri de la compra devuelve los metadatos del "busco"', (await call(M8,mk,U,'uri',[pc0])).ret[0]==='ipfs://busco');
// el flujo normal sigue: solo el comprador confirma, reclama el ítem
t('solo el comprador confirma la recepción (MA)', (await call(M8,mk,SELL,'confirmReceipt',[pc0])).why==='MA' && (await call(M8,mk,BUY,'confirmReceipt',[pc0])).ok);
await call('MEscrow',esc,U,'setStatus',[2]);
t('el comprador reclama el ítem de su compra', (await call(M8,mk,BUY,'claimItem',[pc0])).ok && (await call(M8,mk,U,'balanceOf',[pc0,S(BUY)])).ret[0]===1n);
// cancelar: devuelve todo el depósito
const bj2 = await jb(BUY); await mkReq(BUY,{priceCOPCents:PESOS20K*2n});
const rqId = Number((await call(M8,mk,U,'requestCount')).ret[0])-1; const dep2 = (await getR(rqId)).deposit;
t('solo el comprador cancela antes del vencimiento (B7)', (await call(M8,mk,SELL,'cancelRequest',[rqId])).why==='B7');
t('el comprador cancela y recupera el depósito completo', (await call(M8,mk,BUY,'cancelRequest',[rqId])).ok && (await jb(BUY))===bj2 && (await getR(rqId)).status===2n);
t('un anuncio cancelado no se acepta (B4) ni se cancela dos veces (B4)', (await call(M8,mk,SELL,'acceptRequest',[rqId])).why==='B4' && (await call(M8,mk,BUY,'cancelRequest',[rqId])).why==='B4');
// vencimiento
await mkReq(BUY,{validitySeconds:3600}); const rqE = Number((await call(M8,mk,U,'requestCount')).ret[0])-1; const bjE = await jb(BUY);
T += 3601n;
t('vencido, no se acepta (B5)', (await call(M8,mk,SELL,'acceptRequest',[rqE])).why==='B5');
t('vencido, cualquiera lo cierra y el depósito vuelve SIEMPRE al comprador', (await call(M8,mk,BUY2,'cancelRequest',[rqE])).ok && (await jb(BUY))-bjE===(await getR(rqE)).deposit && (await getR(rqE)).status===2n);
// el JAG baja frente al peso dentro de la banda: el depósito (con margen 25 %) alcanza
await call('MPrice',price,U,'set',[rate(147.15*0.85)]); // -15 %: hacen falta ~17,6 % más de JAG
const rqL = Number((await call(M8,mk,U,'requestCount')).ret[0]); await call('MPrice',price,U,'set',[rate(147.15)]);
await mkReq(BUY,{}); await call('MPrice',price,U,'set',[rate(147.15*0.85)]);
const pcL = Number((await call(M8,mk,U,'purchaseCount')).ret[0]);
t('si el JAG baja 15 % tras publicar, el depósito aún alcanza y se acepta', (await call(M8,mk,SELL,'acceptRequest',[rqL])).ok && Number((await call(M8,mk,U,'purchaseCount')).ret[0])===pcL+1);
const spent = (await call(M8,mk,U,'purchases',[pcL])).ret[4], dd = (await getR(rqL)).deposit;
t('con el JAG más barato se cobra más JAG, pero nunca más que el depósito', spent > price1 && spent <= dd);
// el JAG baja más que el margen (la banda del ancla es del 20 %; con ancla renovada puede pasar): no alcanza -> BQ, comprador cancela
await call('MPrice',price,U,'set',[rate(147.15)]);
await mkReq(BUY,{}); const rqQ = Number((await call(M8,mk,U,'requestCount')).ret[0])-1;
T += 86401n; await call('MPrice',price,U,'set',[rate(147.15*0.80)]); await call(M8,mk,BUY2,'reanchor'); // ancla baja a -20 %
await call('MPrice',price,U,'set',[rate(147.15*0.80*0.80)]); T += 86401n; await call(M8,mk,BUY2,'reanchor'); // otro -20 %: el JAG vale 64 % -> hacen falta +56 % de JAG
t('si el JAG se desploma más que el margen, aceptar revierte (BQ) y el depósito sigue intacto', (await call(M8,mk,SELL,'acceptRequest',[rqQ])).why==='BQ' && (await getR(rqQ)).status===0n);
const bjQ = await jb(BUY);
t('y el comprador recupera todo cancelando', (await call(M8,mk,BUY,'cancelRequest',[rqQ])).ok && (await jb(BUY))-bjQ===(await getR(rqQ)).deposit);
// servicio: condición no aplica, retracto del servicio
await call('MPrice',price,U,'set',[rate(147.15)]); T += 86401n; await call(M8,mk,BUY2,'reanchor').catch(()=>{});
await mkReq(BUY2,{category:5,condition:3,extendedWarrantyDays:30}); const rqS = Number((await call(M8,mk,U,'requestCount')).ret[0])-1;
t('un "busco" de servicio se acepta y el módulo de retracto recibe condición 3, retracto permitido y 30 días extra', (await call(M8,mk,SELL,'acceptRequest',[rqS])).ok && (await call('MHold',hold,U,'lastCond')).ret[0]===3n && (await call('MHold',hold,U,'lastRetract')).ret[0]===true && (await call('MHold',hold,U,'lastExtra')).ret[0]===30n);
// bien digital sellado: sin retracto
await mkReq(BUY2,{category:3,condition:0}); const rqD = Number((await call(M8,mk,U,'requestCount')).ret[0])-1;
t('un "busco" de digital sellado se acepta sin derecho de retracto', (await call(M8,mk,SELL,'acceptRequest',[rqD])).ok && (await call('MHold',hold,U,'lastRetract')).ret[0]===false);
// el contrato custodia exactamente los depósitos de anuncios abiertos
let abiertos = 0n; const nReq = Number((await call(M8,mk,U,'requestCount')).ret[0]);
for (let i=0;i<nReq;i++) { const r = await getR(i); if (r.status===0n) abiertos += r.deposit; }
t('el JAG custodiado es exactamente la suma de los depósitos abiertos', (await jb(mk))===abiertos);
// quien acepta puede ser una wallet cualquiera con KYC y no puede ser el comprador desde otra cuenta propia sin KYC...
t('moduleVersion = 8', (await call(M8,mk,U,'moduleVersion')).ret[0]===8n && (await call(M8,mk,U,'moduleName')).ret[0]==='ClubberMarketplaceV8');

console.log(`\n${p} ok, ${f} fallan`); process.exit(f?1:0);
