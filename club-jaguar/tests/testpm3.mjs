import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs'; import solc from 'solc';
const src = { 'P.sol': { content: fs.readFileSync('../contracts/JagPaymasterV3.sol','utf8') }, 'M.sol': { content: fs.readFileSync('./MocksPM.sol','utf8') } };
const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources: src, settings:{ optimizer:{enabled:true,runs:1}, evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}} } })));
(o.errors||[]).filter(e=>e.severity==='error').forEach(e=>console.log(e.formattedMessage));
const K = {}; for (const [f,cs] of Object.entries(o.contracts)) for (const [n,c] of Object.entries(cs)) K[n] = { abi:c.abi, bytecode:'0x'+c.evm.bytecode.object };
console.log('JagPaymasterV3 bytes:', o.contracts['P.sol'].JagPaymasterV3.evm.deployedBytecode.object.length/2);
const I = n => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Shanghai }), stateManager: new DefaultStateManager() });
const A = n => new Address(hexToBytes('0x'+n.toString(16).padStart(40,'0'))); const S = a => a.toString();
const [EP,OWN,ACC,ACC2,OTRO,INTRUSO] = [1,2,3,4,5,6].map(A); let T = 1_800_000_000n;
const blk = () => ({ header:{ timestamp:T, number:1n, gasLimit:30_000_000n, baseFeePerGas:0n, difficulty:0n, prevRandao:new Uint8Array(32), coinbase:A(0), cliqueSigner:()=>A(0), getBlobGasPrice:()=>0n }});
const dep = async (n,a=[]) => { const r = await evm.runCall({ data: hexToBytes(K[n].bytecode + (a.length?I(n).encodeDeploy(a).slice(2):'')), gasLimit: 12_000_000n, caller: OWN, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy '+n+': '+r.execResult.exceptionError.error); return r.createdAddress; };
const call = async (n,to,c,f,a=[]) => { const r = await evm.runCall({ to, caller:c, data: hexToBytes(I(n).encodeFunctionData(f,a)), gasLimit:12_000_000n, block: blk() });
  if (r.execResult.exceptionError) return { revert:true }; return { ok:true, ret: r.execResult.returnValue.length ? I(n).decodeFunctionResult(f, bytesToHex(r.execResult.returnValue)) : [] }; };
let p=0,f=0; const t=(n,c)=>{c?p++:f++; console.log(c?'OK   ':'FALLA', n)};
const E18=10n**18n;
const tok = await dep('PTok'), feed = await dep('PFeed'), reg = await dep('PReg'), kyc = await dep('PKyc');
const PERM = A(20), PERM2 = A(21), AJENO = A(30);
const pm = await dep('JagPaymasterV3',[S(EP),S(reg),S(tok),S(feed),S(kyc),[S(PERM),S(PERM2)]]);
const XI = new ethers.Interface(['function execute(address,uint256,bytes)','function executeBatch(address[],uint256[],bytes[])','function transfer(address,uint256)']);
const exec = (d)=> XI.encodeFunctionData('execute',[S(d),0n,'0x']);
const batch = (ds)=> XI.encodeFunctionData('executeBatch',[ds.map(S),ds.map(()=>0n),ds.map(()=>'0x')]);
const fees = (prio,max)=>'0x'+((BigInt(prio)<<128n)|BigInt(max)).toString(16).padStart(64,'0');
await call('PFeed',feed,OWN,'set',[10_000_000n, T]);  // POL = $0,10
await call('PReg',reg,OWN,'set',[4_680_661n]);        // JAG = $0,0468 (USD con 8 decimales, como lo entrega el PriceRegistry)
await call('PKyc',kyc,OWN,'set',[S(ACC2),1]); await call('PKyc',kyc,OWN,'set',[S(OTRO),1]);
const op = (a,cd=exec(PERM),pvg=0n,gf='0x'+'00'.repeat(32))=>[S(a),0n,'0x',cd,'0x'+'00'.repeat(32),pvg,gf,'0x','0x'];
const val = (a,cost,cd,pvg,gf)=> call('JagPaymasterV3',pm,EP,'validatePaymasterUserOp',[op(a,cd,pvg,gf),'0x'+'00'.repeat(32),cost]);
const ctx = (r)=> ethers.AbiCoder.defaultAbiCoder().decode(['address','uint256','bool'], r.ret[0]);
const COSTO = 24n*10n**17n; // 2,4 POL = $0,24
// 1) escala
await call('PTok',tok,OWN,'mint',[S(ACC),10n*E18]); await call('PTok',tok,ACC,'approve',[S(pm),ethers.MaxUint256]);
let r = await val(ACC,COSTO); const [,need,paid]=ctx(r);
t(`2,4 POL cobran ~5,13 JAG (la v1 habría cobrado ~0,000005): ${ethers.formatEther(need)}`, r.ok && need > 5n*E18 && need < 52n*E18/10n && paid===true);
t('el paymaster recibió ese JAG', (await call('PTok',tok,OWN,'balanceOf',[S(pm)])).ret[0]===need);
t('a la cuenta se le descontó', (await call('PTok',tok,OWN,'balanceOf',[S(ACC)])).ret[0]===10n*E18-need);
// 2) con saldo pero sin aprobación -> reserva, sin bloquear
await call('PTok',tok,OWN,'mint',[S(ACC2),10n*E18]);
r = await val(ACC2,COSTO);
t('con JAG pero sin aprobación entra la reserva (no se bloquea)', r.ok && ctx(r)[2]===false && (await call('JagPaymasterV3',pm,OWN,'reserveFallbacksUsed',[S(ACC2)])).ret[0]===1n);
t('no se le quitó JAG', (await call('PTok',tok,OWN,'balanceOf',[S(ACC2)])).ret[0]===10n*E18);
// 3) aprobación insuficiente
await call('PTok',tok,ACC2,'approve',[S(pm),need-1n]);
r = await val(ACC2,COSTO); t('aprobación menor al cobro: reserva', r.ok && ctx(r)[2]===false);
t('la reserva se limita a 3 por cuenta (a la 4.ª revierte)', (await val(ACC2,COSTO)).ok && (await val(ACC2,COSTO)).revert === true);
// 4) cuenta sin saldo: reserva
r = await val(OTRO,COSTO); t('sin JAG: reserva', r.ok && ctx(r)[2]===false);
// 5) escala del registro cambiada -> revierte
await call('PReg',reg,OWN,'set',[4_680_661n*10n**6n]);
t('si el registro cambia de escala, revierte (no sale gratis)', (await val(ACC,COSTO)).revert===true);
await call('PReg',reg,OWN,'set',[4_680_661n/1000n]);
t('precio absurdamente bajo, revierte', (await val(ACC,COSTO)).revert===true);
await call('PReg',reg,OWN,'set',[4_680_661n]);
// 6) feed viejo
T += 3601n; t('feed de Chainlink de hace más de 1 h, revierte', (await val(ACC,COSTO)).revert===true);
await call('PFeed',feed,OWN,'set',[10_000_000n, T]);
// 7) solo el EntryPoint
t('solo el EntryPoint puede validar', (await call('JagPaymasterV3',pm,OTRO,'validatePaymasterUserOp',[op(ACC),'0x'+'00'.repeat(32),COSTO])).revert===true);
// 8) postOp devuelve lo cobrado de más
const c1 = ethers.AbiCoder.defaultAbiCoder().encode(['address','uint256','bool'],[S(ACC),need,true]);
const antes = (await call('PTok',tok,OWN,'balanceOf',[S(ACC)])).ret[0];
t('postOp reembolsa lo no gastado', (await call('JagPaymasterV3',pm,EP,'postOp',[0,c1,COSTO/2n,0n])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(ACC)])).ret[0] > antes);
const c2 = ethers.AbiCoder.defaultAbiCoder().encode(['address','uint256','bool'],[S(ACC),need,false]);
const a2 = (await call('PTok',tok,OWN,'balanceOf',[S(ACC)])).ret[0];
t('postOp de reserva no reembolsa', (await call('JagPaymasterV3',pm,EP,'postOp',[0,c2,COSTO/2n,0n])).ok && (await call('PTok',tok,OWN,'balanceOf',[S(ACC)])).ret[0]===a2);
// 9) NUEVO v3: la reserva solo patrocina cuentas verificadas y con costo acotado
r = await val(INTRUSO,COSTO); t('cuenta SIN KYC: la reserva NO la patrocina (revierte)', r.revert===true);
t('y no se le contó ningún uso de la reserva', (await call('JagPaymasterV3',pm,OWN,'reserveFallbacksUsed',[S(INTRUSO)])).ret[0]===0n);
await call('PKyc',kyc,OWN,'set',[S(INTRUSO),1]); r = await val(INTRUSO,COSTO); t('con KYC nivel 1 sí entra la reserva', r.ok && ctx(r)[2]===false);
t('operación con costo sobre el tope (5 POL): revierte', (await val(OTRO,5n*E18)).revert===true);
await call('PTok',tok,OWN,'mint',[S(A(7)),10n*E18]); await call('PTok',tok,A(7),'approve',[S(pm),ethers.MaxUint256]);
r = await val(A(7),COSTO); t('quien paga su gas en JAG no necesita KYC', r.ok && ctx(r)[2]===true);
t('solo el dueño cambia el tope', (await call('JagPaymasterV3',pm,OTRO,'setMaxOpCost',[1n])).revert===true && (await call('JagPaymasterV3',pm,OWN,'setMaxOpCost',[6n*E18])).ok);
// 10) tope al precio de gas y a la propina declarados
await call('PKyc',kyc,OWN,'set',[S(A(8)),1]);
t('maxFee inflado (5.000 gwei) con KYC: revierte', (await val(A(8),COSTO,exec(PERM),0n,fees(30n*10n**9n,5000n*10n**9n))).revert===true);
t('propina inflada (500 gwei) con KYC: revierte', (await val(A(8),COSTO,exec(PERM),0n,fees(500n*10n**9n,600n*10n**9n))).revert===true);
t('precios normales (propina 30, maxFee 300 gwei): pasa', (await val(A(8),COSTO,exec(PERM),0n,fees(30n*10n**9n,300n*10n**9n))).ok===true);
t('solo el dueño cambia los topes de precio', (await call('JagPaymasterV3',pm,OTRO,'setMaxFeeCap',[1n])).revert===true && (await call('JagPaymasterV3',pm,OTRO,'setMaxPriorityCap',[1n])).revert===true);
// 11) NUEVO: el ataque real del 25-dic (operación vacía, preVerificationGas 1e12) y variantes
await call('PKyc',kyc,OWN,'set',[S(A(9)),1]); await call('PTok',tok,OWN,'mint',[S(A(9)),1000n*E18]); await call('PTok',tok,A(9),'approve',[S(pm),ethers.MaxUint256]); // paga en JAG: así los positivos no gastan los 3 usos de la reserva
t('ATAQUE REAL: callData vacío + preVerificationGas 1e12: revierte', (await val(A(9),COSTO,'0x',10n**12n)).revert===true);
t('callData vacío solo (sin gas inflado): revierte', (await val(A(9),COSTO,'0x')).revert===true);
t('preVerificationGas 1e12 con callData válido: revierte', (await val(A(9),COSTO,exec(PERM),10n**12n)).revert===true);
t('preVerificationGas normal (80.000) con callData válido: pasa', (await val(A(9),COSTO,exec(PERM),80000n)).ok===true);
t('preVerificationGas justo sobre el tope (300.001): revierte', (await val(A(9),COSTO,exec(PERM),300001n)).revert===true);
// 12) lista de destinos
t('execute a un contrato que NO está en la lista: revierte', (await val(A(9),COSTO,exec(AJENO))).revert===true);
t('execute al segundo contrato permitido: pasa', (await val(A(9),COSTO,exec(PERM2))).ok===true);
t('execute a la propia cuenta: pasa', (await val(A(9),COSTO,exec(A(9)))).ok===true);
t('executeBatch con todos permitidos: pasa', (await val(A(9),COSTO,batch([PERM,PERM2,A(9)]))).ok===true);
t('executeBatch con UN destino ajeno: revierte', (await val(A(9),COSTO,batch([PERM,AJENO,PERM2]))).revert===true);
t('executeBatch vacío: revierte', (await val(A(9),COSTO,batch([]))).revert===true);
t('executeBatch de 11 destinos: revierte', (await val(A(9),COSTO,batch(Array(11).fill(PERM)))).revert===true);
t('executeBatch de 10 destinos: pasa', (await val(A(9),COSTO,batch(Array(10).fill(PERM)))).ok===true);
t('selector desconocido (transfer directo al paymaster): revierte', (await val(A(9),COSTO,XI.encodeFunctionData('transfer',[S(PERM),1n]))).revert===true);
t('callData de 3 bytes: revierte', (await val(A(9),COSTO,'0x123456')).revert===true);
t('callData execute truncado: revierte', (await val(A(9),COSTO,exec(PERM).slice(0,80))).revert===true);
t('el dueño puede permitir un contrato nuevo y solo el dueño', (await call('JagPaymasterV3',pm,OTRO,'setAllowedTarget',[S(AJENO),true])).revert===true && (await call('JagPaymasterV3',pm,OWN,'setAllowedTarget',[S(AJENO),true])).ok && (await val(A(9),COSTO,exec(AJENO))).ok===true);
t('y puede quitarlo', (await call('JagPaymasterV3',pm,OWN,'setAllowedTarget',[S(AJENO),false])).ok && (await val(A(9),COSTO,exec(AJENO))).revert===true);
t('la cuenta que paga en JAG también debe cumplir las reglas (callData ajeno revierte)', (await val(A(7),COSTO,exec(AJENO))).revert===true);
t('un intruso sin KYC no pasa ni con callData perfecto', (await val(A(40),COSTO,exec(PERM),80000n)).revert===true);
console.log(`\n${p} ok, ${f} fallan`); process.exit(f?1:0);
