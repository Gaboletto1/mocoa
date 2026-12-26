#!/usr/bin/env node
// Mocoa — decodifica la operación que vació el depósito del paymaster. Solo lectura. Ejecutar en ~/mocoa-deploy.
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const TX = '0x2e5f0787dc1f37bd5a0f34ece4573f604b0502955cbc82da16d109be6d805d67', EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const OP = '(address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature)';
const I = new ethers.Interface([`function handleOps(${OP}[] ops, address beneficiary)`, 'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)']);
const g = (w) => (BigInt(w) / 10n ** 9n).toString() + ' gwei', hi = (b) => BigInt(b) >> 128n, lo = (b) => BigInt(b) & ((1n << 128n) - 1n);
console.log('verOperacion v1');
(async () => {
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const [tx, rc] = await Promise.all([p.getTransaction(TX), p.getTransactionReceipt(TX)]);
  const blk = await p.getBlock(rc.blockNumber);
  console.log(`\nTransacción: de ${tx.from} a ${tx.to} | estado ${rc.status ? 'ok' : 'falló'}`);
  console.log(`  gas usado por la transacción: ${rc.gasUsed} | precio que pagó ELLA: ${g(rc.gasPrice)} | costo real para ella: ${ethers.formatEther(rc.gasUsed * rc.gasPrice)} POL`);
  console.log(`  base fee del bloque: ${g(blk.baseFeePerGas)}`);
  const d = I.parseTransaction({ data: tx.data });
  console.log(`  handleOps: ${d.args.ops.length} operación(es) | beneficiario: ${d.args.beneficiary}`);
  for (const o of d.args.ops) {
    const gl = o.accountGasLimits, pm = o.paymasterAndData;
    console.log(`\nOperación de ${o.sender} (nonce ${o.nonce})`);
    console.log(`  maxFeePerGas declarado: ${g(lo(o.gasFees))} | maxPriorityFeePerGas declarado: ${g(hi(o.gasFees))}`);
    console.log(`  límites: verificación ${hi(gl)} | llamada ${lo(gl)} | preVerificación ${o.preVerificationGas}`);
    console.log(`  paymasterAndData: paymaster ${ethers.dataSlice(pm, 0, 20)} | verif ${BigInt(ethers.dataSlice(pm, 20, 36))} | postOp ${BigInt(ethers.dataSlice(pm, 36, 52))}`);
    console.log(`  initCode: ${o.initCode === '0x' ? 'ninguno (la cuenta ya existía)' : o.initCode.length / 2 - 1 + ' bytes (crea la cuenta)'}`);
    console.log(`  callData: ${o.callData.length / 2 - 1} bytes | selector ${o.callData.slice(0, 10)} | inicio ${o.callData.slice(0, 138)}`);
  }
  for (const l of rc.logs) if (l.address.toLowerCase() === EP.toLowerCase() && l.topics[0] === I.getEvent('UserOperationEvent').topicHash) {
    const e = I.parseLog(l); console.log(`\nResultado: éxito=${e.args.success} | gas que usó la operación: ${e.args.actualGasUsed} | costo cobrado al paymaster: ${ethers.formatEther(e.args.actualGasCost)} POL | precio efectivo: ${g(e.args.actualGasCost / e.args.actualGasUsed)}`);
  }
})().catch((e) => { console.error('✗ ' + (e.shortMessage || e.message)); process.exit(1); });
