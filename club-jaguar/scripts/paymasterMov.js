#!/usr/bin/env node
// Mocoa — a dónde salió el POL del EntryPoint desde tu depósito de 12 POL. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032', PM = '0xAFD0542B6475cae646F4112677216095c2681604', TX = '0x8df3ac7b00fa514b68e76aaf43d66afd32cd7c54d14a938a2361cf7aced2c80d';
console.log('paymasterMov v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const ep = new ethers.Contract(EP, ['function balanceOf(address) view returns (uint256)', 'function getDepositInfo(address) view returns (uint256 deposit,bool staked,uint112 stake,uint32 unstakeDelaySec,uint48 withdrawTime)'], p);
  console.log('Depósito ahora:', ethers.formatEther(await ep.balanceOf(PM)), 'POL');
  const rc = await p.getTransactionReceipt(TX); console.log('Tu depósito entró en el bloque', rc.blockNumber, '| bloque actual', await p.getBlockNumber());
  const por = {}; let total = 0n, n = 0, pageKey;
  do {
    const r = await p.send('alchemy_getAssetTransfers', [{ fromBlock: '0x' + rc.blockNumber.toString(16), toBlock: 'latest', fromAddress: EP, category: ['internal', 'external'], excludeZeroValue: true, maxCount: '0x3e8', ...(pageKey ? { pageKey } : {}) }]);
    for (const t of r.transfers) { const v = ethers.parseEther(String(t.value)); total += v; n++; por[t.to] = (por[t.to] || 0n) + v; }
    pageKey = r.pageKey;
  } while (pageKey);
  console.log(`\nSalidas de POL del EntryPoint desde entonces: ${n} movimientos, ${ethers.formatEther(total)} POL en total`);
  Object.entries(por).sort((a, b) => (b[1] > a[1] ? 1 : -1)).slice(0, 8).forEach(([a, v]) => console.log('  ' + a + '  ' + ethers.formatEther(v) + ' POL'));
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
