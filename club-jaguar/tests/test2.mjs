import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'R.sol': { content: fs.readFileSync('../contracts/SupportNetworkRegistry.sol','utf8') }, 'M.sol': { content: fs.readFileSync('../contracts/RecoveryModule.sol','utf8') }, 'Mocks.sol': { content: fs.readFileSync('Mocks.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('SupportNetworkRegistry bytes:', o.contracts['R.sol'].SupportNetworkRegistry.evm.deployedBytecode.object.length/2);
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Cancun }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [U,G1,G2,G3,X] = [1,11,12,13,14].map(A); let T = 1_800_000_000n;
const blk = () => ({ header:{ timestamp:T, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n, blobGasPrice:0n } });
const dep = async (n,a=[]) => (await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: U, block: blk() })).createdAddress;
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) { let w='?'; try { w = ethers.AbiCoder.defaultAbiCoder().decode(['string'],'0x'+bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch {} return { revert:true, why:w }; }
  return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const reg = await dep('SupportNetworkRegistry'); const G = [S(G1),S(G2),S(G3)];
const gof = async () => (await call('SupportNetworkRegistry', reg, U, 'guardiansOf', [S(U)])).ret;
t('umbral 1 rechazado (S1)', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[G,1])).why==='S1');
t('guardián repetido rechazado (S3)', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[[G[0],G[0],G[1]],2])).why==='S3');
t('uno mismo como guardián rechazado (S2)', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[[S(U),G[0],G[1]],2])).why==='S2');
t('primera configuración es inmediata', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[G,2])).ok && (await gof())[0].length===3 && (await gof())[1]===2n);
t('cambio posterior queda en cola 48 h (vigente sigue igual)', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[[G[0],G[1]],2])).ok && (await gof())[0].length===3);
t('aplicar antes de tiempo falla (S4)', (await call('SupportNetworkRegistry',reg,X,'applyGuardians',[S(U)])).why==='S4');
T += 172800n; t('vencido el retardo, el cambio ya rige', (await gof())[0].length===2);
t('cancelar un cambio lo borra', (await call('SupportNetworkRegistry',reg,U,'setGuardians',[G,3])).ok && (await call('SupportNetworkRegistry',reg,U,'cancelChange')).ok && (await gof())[0].length===2);
// integración con RecoveryModule real
const mod = await dep('RecoveryModule',[S(reg)]); const KO = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'],[1n,2n]), KN = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'],[3n,4n]);
const acc = await dep('MockAccount',[S(mod),KO]);
await call('SupportNetworkRegistry',reg,acc,'setGuardians',[G,2]).catch(()=>{});
// la cuenta debe configurarse a sí misma: lo hace vía MockAccount.call
await call('MockAccount',acc,U,'call',[S(reg), I('SupportNetworkRegistry').encodeFunctionData('setGuardians',[G,2])]);
t('integración: guardianes de la cuenta leídos por el módulo', (await call('RecoveryModule',mod,G1,'approve',[S(acc),KN])).ok && (await call('RecoveryModule',mod,G2,'approve',[S(acc),KN])).ok);
T += 172801n; t('integración: recuperación completa rota la clave', (await call('RecoveryModule',mod,X,'execute',[S(acc)])).ok && (await call('MockAccount',acc,U,'ownerPubKey')).ret[0]===KN);
console.log(`\n${p} ok, ${f} fallan`);
