#!/usr/bin/env node
// Mocoa — operaciones que han usado tu paymaster desde el depósito de 12 POL y cuánto gasto reservaron. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', PM = '0xAFD0542B6475cae646F4112677216095c2681604', TX = '0x8df3ac7b00fa514b68e76aaf43d66afd32cd7c54d14a938a2361cf7aced2c80d';
const I = new ethers.Interface(['event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)']);
const T0 = I.getEvent('UserOperationEvent').topicHash;
console.log('paymasterOps v2');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const ini = (await p.getTransactionReceipt(TX)).blockNumber, fin = await p.getBlockNumber();
  let paso = 10;
  const probar = async (n) => { try { await p.getLogs({ address: EP, fromBlock: ini, toBlock: ini + n - 1, topics: [T0, null, null, ethers.zeroPadValue(PM, 32)] }); return true; } catch { return false; } };
  for (const n of [5000, 2000, 1000, 500, 100, 50, 10]) if (await probar(n)) { paso = n; break; }
  console.log(`Bloques ${ini} a ${fin} (${fin - ini}), rango por consulta: ${paso}`);
  const rangos = []; for (let b = ini; b <= fin; b += paso) rangos.push([b, Math.min(b + paso - 1, fin)]);
  const evs = []; let i = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (i < rangos.length) { const [a, z] = rangos[i++]; for (let k = 0; k < 5; k++) { try { evs.push(...await p.getLogs({ address: EP, fromBlock: a, toBlock: z, topics: [T0, null, null, ethers.zeroPadValue(PM, 32)] })); break; } catch (e) { if (k === 4) throw e; await new Promise((ok) => setTimeout(ok, 400 * (k + 1))); } } } }));
  let costo = 0n; const por = {};
  for (const l of evs) { const d = I.parseLog(l); costo += d.args.actualGasCost; const s = d.args.sender; por[s] = (por[s] || { n: 0, c: 0n, fallo: 0 }); por[s].n++; por[s].c += d.args.actualGasCost; if (!d.args.success) por[s].fallo++; }
  console.log(`\nOperaciones con tu paymaster: ${evs.length} | gas real consumido: ${ethers.formatEther(costo)} POL`);
  Object.entries(por).sort((a, b) => b[1].n - a[1].n).slice(0, 10).forEach(([a, v]) => console.log(`  ${a}  ops ${v.n}  (fallidas ${v.fallo})  ${ethers.formatEther(v.c)} POL`));
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
