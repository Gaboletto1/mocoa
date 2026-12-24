import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'R.sol': { content: fs.readFileSync('../contracts/FirstListingReward.sol','utf8') }, 'M.sol': { content: fs.readFileSync('./MocksRW.sol','utf8') }, 'P.sol': { content: fs.readFileSync('./MocksPM.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('FirstListingReward bytes:', o.contracts['R.sol'].FirstListingReward.evm.deployedBytecode.object.length/2);
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [OWN,RES,ANA,BOB,CAR,ANA2] = [1,2,3,4,5,6].map(A); const H = n => ethers.keccak256(ethers.toUtf8Bytes(n));
const blk = () => ({ header:{ timestamp:1_800_000_000n, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n }});
const dep = async (n,a=[]) => { const r = await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: OWN, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy '+n+': '+r.execResult.exceptionError.error); return r.createdAddress; };
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) { let w='?'; try { w = ethers.AbiCoder.defaultAbiCoder().decode(['string'],'0x'+bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch {} return { revert:true, why:w }; }
  return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const E18=10n**18n, MIN = 100_000n; // anuncio mínimo $1.000 COP
const tok = await dep('PTok'), mk = await dep('RMarket'), kyc = await dep('RKyc'), pr = await dep('RPrice');
const es = await dep('REscrow'), rt = await dep('RRetract');
const rw = await dep('FirstListingReward',[S(mk),S(kyc),S(tok),S(pr),S(RES),MIN,S(OWN),S(es),S(rt)]);
await call('RPrice',pr,OWN,'set',[14716n]);
await call('PTok',tok,OWN,'mint',[S(RES), 100_000n*E18]);
for (const a of [ANA,BOB]) await call('RKyc',kyc,OWN,'set',[S(a),true]);
t('solo compliance registra cédulas (R8)', (await call('FirstListingReward',rw,ANA,'registrar',[S(ANA),H('111')])).why==='R8');
t('no se acepta cédula vacía (R7)', (await call('FirstListingReward',rw,OWN,'registrar',[S(ANA),'0x'+'00'.repeat(32)])).why==='R7');
t('sin cédula registrada no paga (R7)', (await call('FirstListingReward',rw,ANA,'claim',[0])).why==='R7');
await call('FirstListingReward',rw,OWN,'registrar',[S(ANA),H('111')]); await call('FirstListingReward',rw,OWN,'registrar',[S(BOB),H('222')]);
const esperado = 5_000_000n*E18/14716n;
t('quote = $50.000 / 147,16 = '+ethers.formatEther(esperado)+' JAG', (await call('FirstListingReward',rw,OWN,'quote')).ret[0]===esperado);
await call('RMarket',mk,OWN,'add',[S(ANA),1_200_000n]); // 0: Ana, $12.000
await call('RMarket',mk,OWN,'add',[S(BOB),1_200_000n]); // 1: Bob
await call('RMarket',mk,OWN,'add',[S(ANA),50_000n]);    // 2: Ana, $500 (bajo el mínimo)
t('sin approve de la reserva no paga (y no queda marcado como reclamado)', (await call('FirstListingReward',rw,ANA,'claim',[0])).revert===true && (await call('FirstListingReward',rw,OWN,'claimed',[S(ANA)])).ret[0]===false);
await call('PTok',tok,RES,'approve',[S(rw), 700n*E18]); // presupuesto: 2 recompensas
t('reclamar una publicación ajena revierte (R3)', (await call('FirstListingReward',rw,ANA,'claim',[1])).why==='R3');
t('anuncio bajo el mínimo revierte (R5)', (await call('FirstListingReward',rw,ANA,'claim',[2])).why==='R5');
await call('RKyc',kyc,OWN,'set',[S(CAR),false]); await call('FirstListingReward',rw,OWN,'registrar',[S(CAR),H('333')]); await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]);
t('sin KYC revierte (R2)', (await call('FirstListingReward',rw,CAR,'claim',[3])).why==='R2');
await call('RMarket',mk,OWN,'setActive',[0,false]);
t('anuncio cancelado revierte (R3)', (await call('FirstListingReward',rw,ANA,'claim',[0])).why==='R3');
await call('RMarket',mk,OWN,'setActive',[0,true]);
const antes = (await call('PTok',tok,OWN,'balanceOf',[S(RES)])).ret[0];
t('Ana reclama y recibe 339,76 JAG', (await call('FirstListingReward',rw,ANA,'claim',[0])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(ANA)])).ret[0]===esperado);
t('la reserva pagó exactamente eso', antes-(await call('PTok',tok,OWN,'balanceOf',[S(RES)])).ret[0]===esperado);
t('el approve de la reserva se consumió (es el presupuesto)', (await call('PTok',tok,OWN,'allowance',[S(RES),S(rw)])).ret[0]===700n*E18-esperado);
t('Ana no puede reclamar dos veces (R1)', (await call('FirstListingReward',rw,ANA,'claim',[0])).why==='R1');
await call('RMarket',mk,OWN,'add',[S(ANA),1_200_000n]);
t('ni con otra publicación suya (R1)', (await call('FirstListingReward',rw,ANA,'claim',[4])).why==='R1');
// misma cédula, otra wallet: no cobra otra vez
await call('RKyc',kyc,OWN,'set',[S(ANA2),true]); await call('FirstListingReward',rw,OWN,'registrar',[S(ANA2),H('111')]); await call('RMarket',mk,OWN,'add',[S(ANA2),1_200_000n]);
t('la misma cédula en otra wallet no cobra de nuevo (R1)', (await call('FirstListingReward',rw,ANA2,'claim',[5])).why==='R1');
t('tras cobrar, la cédula no se puede reasignar (R1)', (await call('FirstListingReward',rw,OWN,'registrar',[S(ANA),H('999')])).why==='R1');
t('puedeReclamar: Ana ya no, Bob sí', (await call('FirstListingReward',rw,OWN,'puedeReclamar',[S(ANA)])).ret[0]===false && (await call('FirstListingReward',rw,OWN,'puedeReclamar',[S(BOB)])).ret[0]===true);
// el valor sigue el precio del JAG al reclamar
await call('RPrice',pr,OWN,'set',[29432n]); // el JAG vale el doble en pesos
t('si el JAG sube al doble, Bob recibe la mitad de JAG', (await call('FirstListingReward',rw,BOB,'claim',[1])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(BOB)])).ret[0]===5_000_000n*E18/29432n);
// presupuesto agotado
await call('RKyc',kyc,OWN,'set',[S(CAR),true]); await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]);
await call('RPrice',pr,OWN,'set',[14716n]);
t('presupuesto agotado: el reclamo revierte sin pagar de más', (await call('FirstListingReward',rw,CAR,'claim',[6])).revert===true);
// salvaguardas del precio
await call('PTok',tok,RES,'approve',[S(rw), 100_000n*E18]);
await call('RPrice',pr,OWN,'set',[0n]);
t('precio cero revierte (R4)', (await call('FirstListingReward',rw,CAR,'claim',[6])).why==='R4');
await call('RPrice',pr,OWN,'set',[100n]); // $1 COP por JAG -> 50.000 JAG, sobre el tope
t('si el JAG se desplomara, el tope de 1.000 JAG frena el pago (R4)', (await call('FirstListingReward',rw,CAR,'claim',[6])).why==='R4');
// ---- premio por primera venta ----
await call('PTok',tok,RES,'approve',[S(rw), 100_000n*E18]); await call('RPrice',pr,OWN,'set',[14716n]);
const S2 = async (ln,buyer,tx) => call('RMarket',mk,OWN,'setPurchase',[ln,ln,S(buyer),tx]);
const V = async (ln,who) => (await call('FirstListingReward',rw,OWN,'puedeReclamarVenta',[ln,S(who)])).ret[0];
const CS = (ln,who) => call('FirstListingReward',rw,who,'claimSale',[ln]);
const bal = async a => (await call('PTok',tok,OWN,'balanceOf',[S(a)])).ret[0];
// Ana2 sigue con la cédula de Ana (111): su cédula aún no ha cobrado premio por venta
// listing 5 es de ANA2 ($12.000): compra de BOB
await S2(5,BOB,10n);
t('sin escrow Confirmed no paga (V3)', (await CS(5,ANA2)).why==='V3');
await call('REscrow',es,OWN,'set',[10n,7]); // Held
t('Held (ventana de retracto abierta) no paga (V3)', (await CS(5,ANA2)).why==='V3');
await call('REscrow',es,OWN,'set',[10n,2]); await call('RRetract',rt,OWN,'set',[10n,'0x'+'00'.repeat(32),true,1]); // Confirmed pero fase Retractable con retracto permitido
t('Confirmed con fase Retractable y retracto permitido no paga (V5)', (await CS(5,ANA2)).why==='V5');
await call('RRetract',rt,OWN,'set',[10n,H('devolucion'),true,5]); // Closed tras retracto (devuelta)
t('venta devuelta por retracto no paga (V4)', (await CS(5,ANA2)).why==='V4');
await call('RRetract',rt,OWN,'set',[10n,'0x'+'00'.repeat(32),true,5]); // Closed, cobró el vendedor
t('quien no es el vendedor no cobra (V1)', (await CS(5,BOB)).why==='V1');
await S2(5,ANA2,10n);
t('autocompra: comprador = vendedor misma cédula (V7)', (await CS(5,ANA2)).why==='V7');
await S2(5,BOB,10n);
t('puedeReclamarVenta true', (await V(5,ANA2))===true);
const b0 = await bal(ANA2), q0 = 5_000_000n*E18/14716n;
t('vendedor cobra el premio de la primera venta', (await CS(5,ANA2)).ok && (await bal(ANA2))-b0===q0);
t('no cobra dos veces la misma cédula (V6)', (await CS(5,ANA2)).why==='V6');
// misma cédula otra wallet vendedora
await call('RKyc',kyc,OWN,'set',[S(CAR),true]); await call('FirstListingReward',rw,OWN,'registrar',[S(CAR),H('111')]);
await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]); await S2(7,BOB,11n); await call('REscrow',es,OWN,'set',[11n,2]); await call('RRetract',rt,OWN,'set',[11n,'0x'+'00'.repeat(32),false,1]);
t('misma cédula del vendedor en otra wallet no cobra venta (V6)', (await CS(7,CAR)).why==='V6');
// comprador sin cédula registrada
const DAN = A(8); await call('RKyc',kyc,OWN,'set',[S(DAN),true]); await call('FirstListingReward',rw,OWN,'registrar',[S(DAN),H('888')]);
await call('RMarket',mk,OWN,'add',[S(DAN),1_200_000n]); await S2(8,A(9),12n); await call('REscrow',es,OWN,'set',[12n,2]); await call('RRetract',rt,OWN,'set',[12n,'0x'+'00'.repeat(32),false,1]);
t('comprador sin cédula registrada no cuenta (V7)', (await CS(8,DAN)).why==='V7');
await S2(8,BOB,12n);
t('venta pagada directo (sin derecho de retracto) cuenta', (await CS(8,DAN)).ok);
await call('RMarket',mk,OWN,'add',[S(DAN),50_000n]); await S2(9,BOB,13n);
// compras distintas de un mismo anuncio: el id de compra no es el id del anuncio
await call('RKyc',kyc,OWN,'set',[S(A(10)),true]); await call('FirstListingReward',rw,OWN,'registrar',[S(A(10)),H('1010')]); await call('FirstListingReward',rw,OWN,'registrar',[S(A(11)),H('1111')]);
await call('RMarket',mk,OWN,'add',[S(A(10)),1_200_000n]); // anuncio 10 con varias unidades vendidas
await call('RMarket',mk,OWN,'setPurchase',[20,10,S(BOB),30n]); await call('RMarket',mk,OWN,'setPurchase',[21,10,S(BOB),31n]);
for (const x of [30n,31n]) { await call('REscrow',es,OWN,'set',[x,2]); await call('RRetract',rt,OWN,'set',[x,'0x'+'00'.repeat(32),false,1]); }
t('con compras de un mismo anuncio, la 1.ª compra cobra el premio (id de compra ≠ id de anuncio)', (await call('FirstListingReward',rw,A(10),'claimSale',[20])).ok);
t('la 2.ª compra del mismo anuncio no paga otra vez (V6)', (await call('FirstListingReward',rw,A(10),'claimSale',[21])).why==='V6');
console.log(`\n${p} ok, ${f} fallan`); process.exit(f?1:0);
