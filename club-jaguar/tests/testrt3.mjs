import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'RW.sol': { content: fs.readFileSync('../contracts/RetractWarrantyV3.sol','utf8') }, 'M.sol': { content: fs.readFileSync('./MocksRT2.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('RetractWarranty V3 bytes:', o.contracts['RW.sol'].RetractWarranty.evm.deployedBytecode.object.length/2, '(limite 24576)');
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [U,SELL,BUY,OTRO,MKT] = [1,2,3,4,5].map(A); let T = 1_800_000_000n;
const blk = () => ({ header:{ timestamp:T, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n }});
const dep = async (n,a=[]) => { const r = await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: U, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy '+n+' '+r.execResult.exceptionError.error); return r.createdAddress; };
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) { let w='?'; try { w = ethers.AbiCoder.defaultAbiCoder().decode(['string'],'0x'+bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch {} return { ok:false, why:w }; }
  return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const E18 = 10n**18n, H = ethers.id('manifestacion'), D8 = 8n*86400n;
const esc = await dep('MEsc2'); const arb = await dep('MArb2'); const rw = await dep('RetractWarranty',[S(esc), S(arb), S(U)]);
const R = (fn, a=[], who=BUY) => call('RetractWarranty', rw, who, fn, a), E = (fn, a=[]) => call('MEsc2', esc, U, fn, a);
const set = (id, status) => E('set', [id, S(BUY), S(SELL), 100n*E18, status]);
const terms = async (id) => (await R('terms',[id])).ret;
const holds = async (id) => (await R('holdsFor',[id])).ret[0];

// ── Servicio (condición 3 = NotApplicable) ──
await set(1, 0);
t('setTerms de servicio por el operador', (await R('setTerms',[1,3,true,0,5n*E18], MKT)).ok);
t('servicio sin retracto: no se retiene tras la entrega', (await holds(1)) === false);
t('retractService solo lo llama el comprador (o)', (await R('retractService',[1,H], OTRO)).why==='o');
t('retractService exige hash (S)', (await R('retractService',[1,ethers.ZeroHash])).why==='S');
t('el comprador se retracta con el servicio sin prestar (Active)', (await R('retractService',[1,H])).ok);
t('queda registrado el hash del retracto', (await R('retractTerms',[1])).ret[0]===H && (await R('preRetracted',[1])).ret[0]===true);
t('no se puede retractar dos veces (SV3)', (await R('retractService',[1,H])).why==='SV3');
t('un servicio retractado SÍ se retiene al confirmar', (await holds(1)) === true);
t('settlePreRetract antes de la retención falla (H del Escrow)', (await R('settlePreRetract',[1], OTRO)).why==='H');
await E('setStatus',[1,1]); // vendedor marca entregado
t('tras entregado y confirmado (Held) cualquiera ejecuta el reembolso', (await E('setStatus',[1,7])).ok && (await R('settlePreRetract',[1], OTRO)).ok);
t('el comprador recibió todo lo retenido', (await call('MEsc2',esc,U,'paid',[1,S(BUY)])).ret[0] === 100n*E18);
t('la fase quedó Closed (5)', Number((await terms(1)).phase)===5);
t('el reembolso no se repite', (await R('settlePreRetract',[1], OTRO)).ok===false);

// ── Servicio ya prestado: sin retracto ──
await set(2, 0); await R('setTerms',[2,3,true,0,5n*E18], MKT);
await E('setStatus',[2,1]); // Delivered
t('servicio ya entregado: retractService rechazado (SV2)', (await R('retractService',[2,H])).why==='SV2');
t('servicio entregado y sin retracto: no hay retención (el vendedor cobra directo)', (await holds(2)) === false);
t('retract() clásico bloqueado para servicios (SV6)', (await R('retract',[2,H])).why==='SV6');
t('settlePreRetract sin retracto previo falla (SV5)', (await R('settlePreRetract',[2], OTRO)).why==='SV5');

// ── Vendedor no cobra un servicio retractado ──
await set(3, 0); await R('setTerms',[3,3,true,0,5n*E18], MKT); await R('retractService',[3,H]);
await E('setStatus',[3,7]); await R('startWindows',[3], OTRO);
T += D8 + 10n;
t('el vendedor no puede cobrar un servicio retractado (SV4)', (await R('claimAfterRetract',[3], SELL)).why==='SV4');

// ── Bienes: comportamiento de V1 intacto ──
await set(4, 0);
t('setTerms de bien nuevo con retracto', (await R('setTerms',[4,0,true,0,5n*E18], MKT)).ok);
t('retractService no aplica a bienes (SV1)', (await R('retractService',[4,H])).why==='SV1');
t('bien con retracto: se retiene al confirmar', (await holds(4)) === true);
await E('setStatus',[4,7]);
t('el vendedor NO cobra antes de que corran los plazos (J) — corrección', (await R('claimAfterRetract',[4], SELL)).why==='J');
t('startWindows fija el plazo de 8 días', (await R('startWindows',[4], OTRO)).ok && (await terms(4)).retractDeadline === T + D8);
t('el comprador se retracta del bien dentro del plazo', (await R('retract',[4,H])).ok && Number((await terms(4)).phase)===2);
t('el vendedor confirma la devolución y el comprador recibe', (await R('confirmReturn',[4], SELL)).ok && (await call('MEsc2',esc,U,'paid',[4,S(BUY)])).ret[0] === 100n*E18);

await set(5, 0); await R('setTerms',[5,0,true,0,5n*E18], MKT); await E('setStatus',[5,7]); await R('startWindows',[5], OTRO);
t('plazo vigente: el vendedor no cobra aún (J)', (await R('claimAfterRetract',[5], SELL)).why==='J');
T += D8 + 10n;
t('vencido el plazo, el vendedor cobra el bien', (await R('claimAfterRetract',[5], SELL)).ok && (await call('MEsc2',esc,U,'paid',[5,S(SELL)])).ret[0] === 100n*E18);

// ── Bien sin retracto (perecedero) ──
await set(6, 0); await R('setTerms',[6,0,false,0,5n*E18], MKT);
t('bien sin retracto: nunca se retiene', (await holds(6)) === false);
t('versión 3', Number((await R('moduleVersion')).ret[0])===3);

// ══ V3: startWindows solo tras la confirmación y una sola vez ══
const D365 = 365n*86400n;
await set(10, 0); await R('setTerms',[10,0,false,0,5n*E18], MKT);       // bien sin retracto (perecedero/digital…)
t('startWindows con la compra Active se rechaza (SV8)', (await R('startWindows',[10], OTRO)).why==='SV8');
await E('setStatus',[10,1]);
t('startWindows con la compra Delivered se rechaza (SV8)', (await R('startWindows',[10], OTRO)).why==='SV8');
await E('setStatus',[10,2]);
t('startWindows tras confirmar (Confirmed) funciona', (await R('startWindows',[10], OTRO)).ok);
const w1 = (await terms(10)).warrantyDeadline;
t('la garantía legal (365 d) corre desde la confirmación', w1 === T + D365);
t('segunda llamada rechazada: no se puede alargar la garantía (Q)', (await R('startWindows',[10], OTRO)).why==='Q');
t('la garantía no cambió', (await terms(10)).warrantyDeadline === w1);

// ══ V3: garantía con el precio liquidado ══
t('garantía de un bien no retenido ya pagado: reclamable (antes quedaba bloqueada)', (await R('claimWarranty',[10])).ok);
t('queda en WarrantyOpen (4) y el vendedor bloqueado', Number((await terms(10)).phase)===4 && (await R('isBlocked',[S(SELL)])).ret[0]===true);
t('no se puede reclamar dos veces a la vez (Q)', (await R('claimWarranty',[10])).why==='Q');

await set(11, 0); await R('setTerms',[11,0,false,0,5n*E18], MKT); await E('setStatus',[11,2]);
t('sin startWindows no hay garantía (SV7)', (await R('claimWarranty',[11])).why==='SV7');
await R('startWindows',[11], OTRO);
t('solo el comprador reclama (o)', (await R('claimWarranty',[11], OTRO)).why==='o');

await set(12, 0); await R('setTerms',[12,3,true,30,5n*E18], MKT); await E('setStatus',[12,2]); await R('startWindows',[12], OTRO);
t('servicio con 30 días extra: la garantía extra ya es reclamable', (await terms(12)).warrantyDeadline === T + 30n*86400n && (await R('claimWarranty',[12])).ok);

const SELL2 = A(7); await E('set',[13, S(BUY), S(SELL2), 100n*E18, 0]); await R('setTerms',[13,0,true,0,5n*E18], MKT); await E('setStatus',[13,7]); await R('startWindows',[13], OTRO);
t('bien con pago retenido (Held): la garantía NO se reclama hasta liquidar (Q)', (await R('claimWarranty',[13])).why==='Q');
T += 20n*86400n; await R('claimAfterRetract',[13], SELL2);
t('liquidado el pago retenido, la garantía sí se reclama', Number((await terms(13)).phase)===5 && (await R('claimWarranty',[13])).ok);

await set(15, 0); await R('setTerms',[15,3,true,10,5n*E18], MKT); await R('retractService',[15,H]); await E('setStatus',[15,7]); await R('startWindows',[15], OTRO);
t('servicio retractado y retenido: sin garantía hasta el reembolso (Q)', (await R('claimWarranty',[15])).why==='Q');

await set(16, 0); await R('setTerms',[16,0,false,0,5n*E18], MKT); await E('setStatus',[16,2]); await R('startWindows',[16], OTRO);
T += D365 + 10n;
t('vencido el plazo la garantía se rechaza (w)', (await R('claimWarranty',[16])).why==='w');
console.log(`\n${p} ok, ${f} fallan`); process.exit(f?1:0);
