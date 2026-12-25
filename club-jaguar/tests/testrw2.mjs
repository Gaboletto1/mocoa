import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'R.sol': { content: fs.readFileSync('../contracts/FirstListingRewardV2.sol','utf8') }, 'M.sol': { content: fs.readFileSync('./MocksRW2.sol','utf8') }, 'P.sol': { content: fs.readFileSync('./MocksPM.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('FirstListingReward bytes:', o.contracts['R.sol'].FirstListingRewardV2.evm.deployedBytecode.object.length/2);
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [OWN,RES,ANA,BOB,CAR,ANA2] = [1,2,3,4,5,6].map(A); const H = n => ethers.keccak256(ethers.toUtf8Bytes(n));
let TS = 1_798_100_000n; // reloj de la prueba: el módulo se despliega en este instante (la ventana de Navidad abre al desplegar) y luego se mueve
const blk = () => ({ header:{ timestamp:TS, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n }});
const dep = async (n,a=[]) => { const r = await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: OWN, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy '+n+': '+r.execResult.exceptionError.error); return r.createdAddress; };
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) { let w='?'; try { w = ethers.AbiCoder.defaultAbiCoder().decode(['string'],'0x'+bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch {} return { revert:true, why:w }; }
  return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const E18=10n**18n, MIN = 100_000n; // anuncio mínimo $1.000 COP
const tok = await dep('PTok'), mk = await dep('RMarket'), kyc = await dep('RKyc'), pr = await dep('RPrice');
const es = await dep('REscrow'), rt = await dep('RRetract');
const rw = await dep('FirstListingRewardV2',[S(mk),S(kyc),S(tok),S(pr),S(RES),MIN,S(OWN),S(es),S(rt)]);
await call('RPrice',pr,OWN,'set',[14716n]);
await call('PTok',tok,OWN,'mint',[S(RES), 100_000n*E18]);
for (const a of [ANA,BOB]) await call('RKyc',kyc,OWN,'set',[S(a),true]);
t('solo compliance registra cédulas (R8)', (await call('FirstListingRewardV2',rw,ANA,'registrar',[S(ANA),H('111')])).why==='R8');
t('no se acepta cédula vacía (R7)', (await call('FirstListingRewardV2',rw,OWN,'registrar',[S(ANA),'0x'+'00'.repeat(32)])).why==='R7');
t('sin cédula registrada no paga (R7)', (await call('FirstListingRewardV2',rw,ANA,'claim',[0])).why==='R7');
await call('FirstListingRewardV2',rw,OWN,'registrar',[S(ANA),H('111')]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(BOB),H('222')]);
const esperado = 5_000_000n*E18/14716n;
t('quote = $50.000 / 147,16 = '+ethers.formatEther(esperado)+' JAG', (await call('FirstListingRewardV2',rw,OWN,'quote')).ret[0]===esperado);
await call('RMarket',mk,OWN,'add',[S(ANA),1_200_000n]); // 0: Ana, $12.000
await call('RMarket',mk,OWN,'add',[S(BOB),1_200_000n]); // 1: Bob
await call('RMarket',mk,OWN,'add',[S(ANA),50_000n]);    // 2: Ana, $500 (bajo el mínimo)
t('sin approve de la reserva no paga (y no queda marcado como reclamado)', (await call('FirstListingRewardV2',rw,ANA,'claim',[0])).revert===true && (await call('FirstListingRewardV2',rw,OWN,'claimed',[S(ANA)])).ret[0]===false);
await call('PTok',tok,RES,'approve',[S(rw), 700n*E18]); // presupuesto: 2 recompensas
t('reclamar una publicación ajena revierte (R3)', (await call('FirstListingRewardV2',rw,ANA,'claim',[1])).why==='R3');
t('anuncio bajo el mínimo revierte (R5)', (await call('FirstListingRewardV2',rw,ANA,'claim',[2])).why==='R5');
await call('RKyc',kyc,OWN,'set',[S(CAR),false]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(CAR),H('333')]); await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]);
t('sin KYC revierte (R2)', (await call('FirstListingRewardV2',rw,CAR,'claim',[3])).why==='R2');
await call('RMarket',mk,OWN,'setActive',[0,false]);
t('anuncio cancelado revierte (R3)', (await call('FirstListingRewardV2',rw,ANA,'claim',[0])).why==='R3');
await call('RMarket',mk,OWN,'setActive',[0,true]);
const antes = (await call('PTok',tok,OWN,'balanceOf',[S(RES)])).ret[0];
t('Ana reclama y recibe 339,76 JAG', (await call('FirstListingRewardV2',rw,ANA,'claim',[0])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(ANA)])).ret[0]===esperado);
t('la reserva pagó exactamente eso', antes-(await call('PTok',tok,OWN,'balanceOf',[S(RES)])).ret[0]===esperado);
t('el approve de la reserva se consumió (es el presupuesto)', (await call('PTok',tok,OWN,'allowance',[S(RES),S(rw)])).ret[0]===700n*E18-esperado);
t('Ana no puede reclamar dos veces (R1)', (await call('FirstListingRewardV2',rw,ANA,'claim',[0])).why==='R1');
await call('RMarket',mk,OWN,'add',[S(ANA),1_200_000n]);
t('ni con otra publicación suya (R1)', (await call('FirstListingRewardV2',rw,ANA,'claim',[4])).why==='R1');
// misma cédula, otra wallet: no cobra otra vez
await call('RKyc',kyc,OWN,'set',[S(ANA2),true]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(ANA2),H('111')]); await call('RMarket',mk,OWN,'add',[S(ANA2),1_200_000n]);
t('la misma cédula en otra wallet no cobra de nuevo (R1)', (await call('FirstListingRewardV2',rw,ANA2,'claim',[5])).why==='R1');
t('tras cobrar, la cédula no se puede reasignar (R1)', (await call('FirstListingRewardV2',rw,OWN,'registrar',[S(ANA),H('999')])).why==='R1');
t('puedeReclamar: Ana ya no, Bob sí', (await call('FirstListingRewardV2',rw,OWN,'puedeReclamar',[S(ANA)])).ret[0]===false && (await call('FirstListingRewardV2',rw,OWN,'puedeReclamar',[S(BOB)])).ret[0]===true);
// el valor sigue el precio del JAG al reclamar
await call('RPrice',pr,OWN,'set',[29432n]); // el JAG vale el doble en pesos
t('si el JAG sube al doble, Bob recibe la mitad de JAG', (await call('FirstListingRewardV2',rw,BOB,'claim',[1])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(BOB)])).ret[0]===5_000_000n*E18/29432n);
// presupuesto agotado
await call('RKyc',kyc,OWN,'set',[S(CAR),true]); await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]);
await call('RPrice',pr,OWN,'set',[14716n]);
t('presupuesto agotado: el reclamo revierte sin pagar de más', (await call('FirstListingRewardV2',rw,CAR,'claim',[6])).revert===true);
// salvaguardas del precio
await call('PTok',tok,RES,'approve',[S(rw), 100_000n*E18]);
await call('RPrice',pr,OWN,'set',[0n]);
t('precio cero revierte (R4)', (await call('FirstListingRewardV2',rw,CAR,'claim',[6])).why==='R4');
await call('RPrice',pr,OWN,'set',[100n]); // $1 COP por JAG -> 50.000 JAG, sobre el tope
t('si el JAG se desplomara, el tope de 1.000 JAG frena el pago (R4)', (await call('FirstListingRewardV2',rw,CAR,'claim',[6])).why==='R4');
// ---- premio por primera venta ----
await call('PTok',tok,RES,'approve',[S(rw), 100_000n*E18]); await call('RPrice',pr,OWN,'set',[14716n]);
const S2 = async (ln,buyer,tx) => call('RMarket',mk,OWN,'setPurchase',[ln,ln,S(buyer),tx]);
const V = async (ln,who) => (await call('FirstListingRewardV2',rw,OWN,'puedeReclamarVenta',[ln,S(who)])).ret[0];
const CS = (ln,who) => call('FirstListingRewardV2',rw,who,'claimSale',[ln]);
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
await call('RKyc',kyc,OWN,'set',[S(CAR),true]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(CAR),H('111')]);
await call('RMarket',mk,OWN,'add',[S(CAR),1_200_000n]); await S2(7,BOB,11n); await call('REscrow',es,OWN,'set',[11n,2]); await call('RRetract',rt,OWN,'set',[11n,'0x'+'00'.repeat(32),false,1]);
t('misma cédula del vendedor en otra wallet no cobra venta (V6)', (await CS(7,CAR)).why==='V6');
// comprador sin cédula registrada
const DAN = A(8); await call('RKyc',kyc,OWN,'set',[S(DAN),true]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(DAN),H('888')]);
await call('RMarket',mk,OWN,'add',[S(DAN),1_200_000n]); await S2(8,A(9),12n); await call('REscrow',es,OWN,'set',[12n,2]); await call('RRetract',rt,OWN,'set',[12n,'0x'+'00'.repeat(32),false,1]);
t('comprador sin cédula registrada no cuenta (V7)', (await CS(8,DAN)).why==='V7');
await S2(8,BOB,12n);
t('venta pagada directo (sin derecho de retracto) cuenta', (await CS(8,DAN)).ok);
await call('RMarket',mk,OWN,'add',[S(DAN),50_000n]); await S2(9,BOB,13n);
// compras distintas de un mismo anuncio: el id de compra no es el id del anuncio
await call('RKyc',kyc,OWN,'set',[S(A(10)),true]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(A(10)),H('1010')]); await call('FirstListingRewardV2',rw,OWN,'registrar',[S(A(11)),H('1111')]);
await call('RMarket',mk,OWN,'add',[S(A(10)),1_200_000n]); // anuncio 10 con varias unidades vendidas
await call('RMarket',mk,OWN,'setPurchase',[20,10,S(BOB),30n]); await call('RMarket',mk,OWN,'setPurchase',[21,10,S(BOB),31n]);
for (const x of [30n,31n]) { await call('REscrow',es,OWN,'set',[x,2]); await call('RRetract',rt,OWN,'set',[x,'0x'+'00'.repeat(32),false,1]); }
t('con compras de un mismo anuncio, la 1.ª compra cobra el premio (id de compra ≠ id de anuncio)', (await call('FirstListingRewardV2',rw,A(10),'claimSale',[20])).ok);
t('la 2.ª compra del mismo anuncio no paga otra vez (V6)', (await call('FirstListingRewardV2',rw,A(10),'claimSale',[21])).why==='V6');

// ---- V2: servicios (pagan directo con retracto permitido) y premio al comprador de un "busco X" ----
const R2 = 'FirstListingRewardV2';
const CZ = (pid,who) => call(R2,rw,who,'claimBuy',[pid]);
const SZ = (pid,who) => call(R2,rw,who,'claimSale',[pid]);
const VC = async (pid,who) => (await call(R2,rw,OWN,'puedeReclamarCompra',[pid,S(who)])).ret[0];
const setP = (pid,lid,b,tx) => call('RMarket',mk,OWN,'setPurchase',[pid,lid,S(b),tx]);
const cerrar = async (tx,{st=2,hash='0x'+'00'.repeat(32),allowed=false,phase=1,holds=null}={}) => { await call('REscrow',es,OWN,'set',[tx,st]); await call('RRetract',rt,OWN,'set',[tx,hash,allowed,phase]); if (holds!==null) await call('RRetract',rt,OWN,'setHolds',[tx,holds]); };
const EZ = A(20), FZ = A(21), GZ = A(22), HZ = A(23), IZ = A(24);
for (const [a,d] of [[EZ,'e20'],[FZ,'f21'],[GZ,'g22'],[HZ,'h23'],[IZ,'i24']]) { await call('RKyc',kyc,OWN,'set',[S(a),true]); await call(R2,rw,OWN,'registrar',[S(a),H(d)]); }
await call('RMarket',mk,OWN,'add',[S(FZ),1_200_000n]); // 11: servicio de FZ
await call('RMarket',mk,OWN,'add',[S(GZ),1_200_000n]); // 12: bien de GZ con retracto (retiene)
await call('RMarket',mk,OWN,'add',[S(HZ),1_200_000n]); // 13: anuncio fantasma de un "busco X" aceptado por HZ
await call('RMarket',mk,OWN,'setRequest',[13,1]);
// servicio: retracto permitido pero el módulo no retiene nada -> cuenta como cobrado (en v1 daba V5 siempre)
await setP(40,11,EZ,40n); await cerrar(40n,{allowed:true,phase:1,holds:false});
t('servicio pagado directo (retracto permitido, nada retenido) puede cobrar el premio de venta', (await SZ(40,FZ)).ok);
await setP(41,12,EZ,41n); await cerrar(41n,{allowed:true,phase:1});
t('bien con retracto aún sin cerrar (retiene) no cobra (V5)', (await SZ(41,GZ)).why==='V5');
// comprador de un "busco X"
await setP(42,13,IZ,42n); await cerrar(42n,{allowed:true,phase:1,holds:false});
t('premio de compra: quien no es el comprador no cobra (V1)', (await CZ(42,HZ)).why==='V1');
t('premio de compra: una compra de un anuncio normal no cuenta (VR)', (await CZ(20,BOB)).why==='VR');
t('premio de compra: compra inexistente (V2)', (await CZ(999,IZ)).why==='V2');
await setP(43,13,EZ,43n); await cerrar(43n,{st:7});
t('compra aún retenida no cobra (V3)', (await CZ(43,EZ)).why==='V3');
await setP(44,13,EZ,44n); await cerrar(44n,{hash:H('devolucion'),allowed:true,phase:5});
t('compra devuelta por retracto no cobra (V4)', (await CZ(44,EZ)).why==='V4');
await setP(45,13,EZ,45n); await cerrar(45n,{allowed:true,phase:1});
t('compra con la ventana de retracto abierta no cobra (V5)', (await CZ(45,EZ)).why==='V5');
const DZ = A(30); await setP(47,13,DZ,47n); await cerrar(47n,{allowed:false,phase:1});
t('comprador sin cédula registrada no cobra (V6)', (await CZ(47,DZ)).why==='V6');
t('puedeReclamarCompra: sí para IZ, no para HZ', (await VC(42,IZ))===true && (await VC(42,HZ))===false);
const bz0 = await bal(IZ), qz = 5_000_000n*E18/14716n;
t('el comprador de un "busco X" cobra $50.000 en JAG al completarse la compra', (await CZ(42,IZ)).ok && (await bal(IZ))-bz0===qz);
t('no cobra dos veces con la misma cédula (V6)', (await CZ(42,IZ)).why==='V6');
await setP(46,13,EZ,46n); await cerrar(46n,{allowed:true,phase:5});
t('Closed tras la ventana de retracto: otro comprador sí cobra', (await CZ(46,EZ)).ok);
t('el premio de compra no gasta el de venta: el vendedor del "busco" cobra el suyo por la misma operación', (await SZ(42,HZ)).ok);
t('el premio de venta del comprador del "busco" sigue libre para cuando venda', (await call(R2,rw,OWN,'docSaleUsed',[H('i24')])).ret[0]===false);
await setP(48,13,EZ,48n); await cerrar(48n,{allowed:true,phase:5});
t('un comprador no cobra otro premio de compra con otra compra (V6)', (await CZ(48,EZ)).why==='V6');
// misma cédula comprando y vendiendo (autocompra por dos wallets de la misma cédula) no cobra
const JZ = A(25); await call('RKyc',kyc,OWN,'set',[S(JZ),true]); await call(R2,rw,OWN,'registrar',[S(JZ),H('h23')]);
await setP(49,13,JZ,49n); await cerrar(49n,{allowed:true,phase:5});
t('comprador y vendedor con la misma cédula no cobran (V7)', (await CZ(49,JZ)).why==='V7');


// ---- Premio de Navidad: $200.000 COP, una por cédula, para quien verifique su cédula el 25-dic-2026 (hora de Bogotá) ----
const INI = 1_798_100_000n, FIN = 1798261200n; // INI = instante del despliegue
const NA = (n) => A(40+n);
const reg = async (n, doc, kycOk=true) => { await call('RKyc',kyc,OWN,'set',[S(NA(n)),kycOk]); return call(R2,rw,OWN,'registrar',[S(NA(n)),H(doc)]); };
const CN = (n) => call(R2,rw,NA(n),'claimNavidad');
const PN = async (n) => (await call(R2,rw,OWN,'puedeReclamarNavidad',[S(NA(n))])).ret[0];
await call('PTok',tok,RES,'approve',[S(rw), 1_000_000n*E18]); await call('RPrice',pr,OWN,'set',[14716n]);
const qn = 20_000_000n*E18/14716n;
t('quoteNavidad = $200.000 / 147,16 = '+ethers.formatEther(qn)+' JAG', (await call(R2,rw,OWN,'quoteNavidad')).ret[0]===qn);
t('en el instante del despliegue ya cuenta (ventana abierta antes de las 00:00 del 25)', (await CN(0)).why==='N1' && (await reg(0,'nav-despliegue')).ok && (await PN(0))===true);
TS = INI - 1n; await reg(1,'nav-1seg-antes');
t('un segundo antes del despliegue no cuenta (N2)', (await CN(1)).why==='N2');
TS = 1_798_174_799n; await reg(2,'nav-23-59-del-24');
t('a las 23:59:59 del 24 ya cuenta', (await PN(2))===true);
const bn0 = await bal(NA(2));
t('cobra $200.000 COP en JAG', (await CN(2)).ok && (await bal(NA(2)))-bn0===qn);
t('no cobra dos veces (N3)', (await CN(2)).why==='N3' && (await PN(2))===false);
TS = INI + 3600n; await call('RKyc',kyc,OWN,'set',[S(NA(3)),true]);
t('la misma cédula en otra wallet no cobra de nuevo (N3)', (await call(R2,rw,OWN,'registrar',[S(NA(3)),H('nav-23-59-del-24')])).ok && (await CN(3)).why==='N3');
TS = FIN - 1n; await reg(4,'nav-ultimo-segundo');
TS = FIN; await reg(5,'nav-fin');
t('el último segundo del 25 sí cuenta; desde las 00:00 del 26 no', (await PN(4))===true && (await PN(5))===false && (await CN(5)).why==='N2');
TS = 1_800_000_000n; // ya pasó el 25: quien se verificó ese día puede cobrar después
const bn4 = await bal(NA(4));
t('quien se verificó el 25 puede cobrar después, mientras la Reserve tenga presupuesto', (await CN(4)).ok && (await bal(NA(4)))-bn4===qn);
TS = INI + 10n; await reg(6,'nav-sin-kyc',false);
t('sin KYC vigente no cobra (R2)', (await CN(6)).why==='R2' && (await PN(6))===false);
t('sin cédula registrada no cobra (N1)', (await call(R2,rw,A(99),'claimNavidad')).why==='N1');
await reg(7,'nav-sin-presupuesto'); await call('PTok',tok,RES,'approve',[S(rw), 0n]);
t('sin presupuesto en la Reserve revierte y no marca la cédula como cobrada', (await CN(7)).revert===true && (await PN(7))===true);
await call('PTok',tok,RES,'approve',[S(rw), 1_000_000n*E18]);
t('con presupuesto de nuevo, cobra', (await CN(7)).ok);
await reg(8,'nav-precio'); await call('RPrice',pr,OWN,'set',[100n]);
t('si el JAG se desplomara, el tope de 5.000 JAG frena el pago (R4)', (await CN(8)).why==='R4');
await call('RPrice',pr,OWN,'set',[0n]);
t('precio cero revierte (R4)', (await CN(8)).why==='R4');
await call('RPrice',pr,OWN,'set',[29432n]);
t('si el JAG sube al doble, el premio es la mitad de JAG', (await CN(8)).ok && (await bal(NA(8)))===20_000_000n*E18/29432n);
await call('RPrice',pr,OWN,'set',[14716n]);
t('el premio de Navidad no gasta los otros: la cédula sigue libre para publicar, vender y comprar', (await call(R2,rw,OWN,'puedeReclamar',[S(NA(2))])).ret[0]===true && (await call(R2,rw,OWN,'docSaleUsed',[H('nav-23-59-del-24')])).ret[0]===false && (await call(R2,rw,OWN,'docBuyUsed',[H('nav-23-59-del-24')])).ret[0]===false);

console.log(`\n${p} ok, ${f} fallan`); process.exit(f?1:0);
