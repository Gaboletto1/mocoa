import { EVM } from '@ethereumjs/evm'; import { Common, Chain, Hardfork } from '@ethereumjs/common'; import { DefaultStateManager } from '@ethereumjs/statemanager';
import { hexToBytes, bytesToHex, Address } from '@ethereumjs/util'; import { ethers } from 'ethers'; import fs from 'node:fs';
const K = JSON.parse(fs.readFileSync('compiled.json','utf8')); const I = (n) => new ethers.Interface(K[n].abi);
const evm = await EVM.create({ common: new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Cancun }), stateManager: new DefaultStateManager() });
const addr = (n) => new Address(hexToBytes('0x' + n.toString(16).padStart(40, '0')));
const [DEV, G1, G2, G3, OUT, ANY] = [1, 11, 12, 13, 99, 50].map(addr); const hexA = (a) => a.toString();
let T = 1_800_000_000n;
const blk = () => ({ header: { timestamp: T, number: 1n, gasLimit: 30_000_000n, baseFeePerGas: 0n, difficulty: 0n, prevRandao: new Uint8Array(32), coinbase: addr(0), cliqueSigner: () => addr(0), getBlobGasPrice: () => 0n, blobGasPrice: 0n } });
async function deploy(name, args = []) { const d = K[name].bytecode + (args.length ? I(name).encodeDeploy(args).slice(2) : ''); const r = await evm.runCall({ data: hexToBytes(d), gasLimit: 12_000_000n, caller: DEV, block: blk() }); if (r.execResult.exceptionError) throw new Error('deploy ' + name); return r.createdAddress; }
async function call(name, to, caller, fn, args = []) { const r = await evm.runCall({ to, caller, data: hexToBytes(I(name).encodeFunctionData(fn, args)), gasLimit: 12_000_000n, block: blk() });
  if (r.execResult.exceptionError) return { revert: true, why: (() => { try { return I(name).parseError(bytesToHex(r.execResult.returnValue))?.args?.[0]; } catch { try { return ethers.AbiCoder.defaultAbiCoder().decode(['string'], '0x' + bytesToHex(r.execResult.returnValue).slice(10))[0]; } catch { return '?'; } } })() };
  return { ok: true, ret: r.execResult.returnValue.length ? I(name).decodeFunctionResult(fn, bytesToHex(r.execResult.returnValue)) : [] }; }
const KEY_OLD = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'], [1n, 2n]), KEY_NEW = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'], [3n, 4n]), KEY_EVIL = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'], [9n, 9n]);
let pass = 0, fail = 0; const t = (n, c) => { c ? pass++ : fail++; console.log((c ? 'OK   ' : 'FALLA'), n); };
const reg = await deploy('MockRegistry'); const mod = await deploy('RecoveryModule', [hexA(reg)]);
const acc = await deploy('MockAccount', [hexA(mod), KEY_OLD]); const accS = hexA(acc);
await call('MockRegistry', reg, DEV, 'set', [accS, [hexA(G1), hexA(G2), hexA(G3)], 2]);
const owner = async () => (await call('MockAccount', acc, DEV, 'ownerPubKey')).ret[0];
const ap = (g, k = KEY_NEW) => call('RecoveryModule', mod, g, 'approve', [accS, k]);
t('no guardián no puede aprobar (R3)', (await ap(OUT)).why === 'R3');
t('clave mal formada rechazada (R1)', (await ap(G1, '0x1234')).why === 'R1');
t('1ª aprobación: aún sin retardo', (await ap(G1)).ok && (await call('RecoveryModule', mod, DEV, 'status', [accS])).ret[0] === 0n);
t('doble aprobación del mismo guardián rechazada (R4)', (await ap(G1)).why === 'R4');
t('un guardián malicioso solo no alcanza el umbral', (await ap(G3, KEY_EVIL)).ok && (await call('RecoveryModule', mod, DEV, 'status', [accS])).ret[0] === 0n);
t('2ª aprobación (M=2) arranca el retardo de 48 h', (await ap(G2)).ok && (await call('RecoveryModule', mod, DEV, 'status', [accS])).ret[0] === T + 172800n);
t('ejecutar antes del retardo falla (R6)', (await call('RecoveryModule', mod, ANY, 'execute', [accS])).why === 'R6');
// cancelación por el dueño
T += 3600n; t('el dueño cancela con su clave (self-call)', (await call('MockAccount', acc, DEV, 'call', [hexA(mod), I('RecoveryModule').encodeFunctionData('cancel')])).ok);
T += 172800n; t('tras cancelar, ejecutar falla (R5)', (await call('RecoveryModule', mod, ANY, 'execute', [accS])).why === 'R5');
t('aprobaciones previas a la cancelación ya no valen: nueva ronda desde cero', (await ap(G1)).ok && (await call('RecoveryModule', mod, DEV, 'status', [accS])).ret[0] === 0n);
// ronda legítima
t('G2 aprueba y arranca el retardo', (await ap(G2)).ok);
T += 172800n + 1n;
t('cualquiera ejecuta tras 48 h', (await call('RecoveryModule', mod, ANY, 'execute', [accS])).ok);
t('la clave del dueño fue rotada', (await owner()) === KEY_NEW);
t('no se puede ejecutar dos veces (R5)', (await call('RecoveryModule', mod, ANY, 'execute', [accS])).why === 'R5');
// expiración
T += 20n * 86400n; const K2 = ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'], [5n, 6n]);
await ap(G1, K2); T += 15n * 86400n; t('aprobación vencida (>14 días) no suma: reinicia el conteo', (await ap(G2, K2)).ok && (await call('RecoveryModule', mod, DEV, 'status', [accS])).ret[0] === 0n);
// ventana de ejecución
await ap(G3, K2); T += 172800n + 7n * 86400n + 5n; t('ejecución fuera de ventana falla (R7)', (await call('RecoveryModule', mod, ANY, 'execute', [accS])).why === 'R7');
// umbral inválido
const reg2 = await deploy('MockRegistry'); const mod2 = await deploy('RecoveryModule', [hexA(reg2)]); const acc2 = await deploy('MockAccount', [hexA(mod2), KEY_OLD]);
await call('MockRegistry', reg2, DEV, 'set', [hexA(acc2), [hexA(G1)], 1]);
t('umbral 1 (un solo guardián) rechazado (R2)', (await call('RecoveryModule', mod2, G1, 'approve', [hexA(acc2), KEY_NEW])).why === 'R2');
console.log(`\n${pass} ok, ${fail} fallan`);
