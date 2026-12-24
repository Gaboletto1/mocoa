#!/usr/bin/env node
// Activa Club Jaguar: parchea SmartAccount (WebAuthn) y despliega SupportNetworkRegistry, RecoveryModule y AccountFactory v3.
// Ejecutar en ~/mocoa-deploy/AccountAbstraction/ :   node activar.js            (simulación: compila, mide, no envía nada)
//                                                     node activar.js --ejecutar (pide confirmación y despliega en Polygon)
'use strict';
const fs = require('fs'), path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const solc = require('solc'); const { ethers } = require('ethers');
const EJ = process.argv.includes('--ejecutar');
const ENTRYPOINT = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const LIMITE = 24576;

// 1) Parche de SmartAccount.sol (idempotente)
function parchear() {
  const f = path.join(__dirname, 'SmartAccount.sol'); let s = fs.readFileSync(f, 'utf8');
  if (s.includes('WebAuthnLib.verify')) return console.log('SmartAccount.sol: ya usa WebAuthn');
  const i = s.indexOf('function _verifySignature('); if (i < 0) throw new Error('No encontré _verifySignature en SmartAccount.sol');
  let d = 0, j = s.indexOf('{', i);
  for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) { j = k + 1; break; } }
  const nuevo = 'function _verifySignature(bytes32 userOpHash, bytes calldata signature)\n        internal\n        view\n        returns (bool)\n    {\n        (uint256 qx, uint256 qy) = abi.decode(ownerPubKey, (uint256, uint256));\n        // Una firma mal formada debe dar SIG_VALIDATION_FAILED, nunca revertir (estimacion de gas del bundler).\n        try this.verifyWebAuthn(userOpHash, signature, qx, qy) returns (bool ok) { return ok; } catch { return false; }\n    }\n\n    /// @dev Solo se invoca a si misma desde _verifySignature; aisla el abi.decode para poder atrapar su revert.\n    function verifyWebAuthn(bytes32 h, bytes calldata s, uint256 qx, uint256 qy) external view returns (bool) {\n        require(msg.sender == address(this), "W0");\n        return WebAuthnLib.verify(h, s, qx, qy);\n    }';
  let out = s.slice(0, i) + nuevo + s.slice(j);
  out = out.replace(/(pragma solidity[^;]*;\s*)/, '$1\nimport "./WebAuthnLib.sol";\n');
  if (!out.includes('import "./WebAuthnLib.sol"')) throw new Error('No encontré pragma en SmartAccount.sol');
  fs.copyFileSync(f, f + '.v2.bak'); fs.writeFileSync(f, out); console.log('SmartAccount.sol parchado (respaldo: SmartAccount.sol.v2.bak)');
}

// 2) Compilación
function compilar() {
  const nombres = ['SmartAccount.sol', 'AccountFactory.sol', 'WebAuthnLib.sol', 'RecoveryModule.sol', 'SupportNetworkRegistry.sol'];
  const sources = {}; for (const n of nombres) sources[n] = { content: fs.readFileSync(path.join(__dirname, n), 'utf8') };
  const o = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 1 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } })));
  const errs = (o.errors || []).filter((e) => e.severity === 'error'); if (errs.length) { errs.forEach((e) => console.error(e.formattedMessage)); throw new Error('Errores de compilación'); }
  const g = (f, n) => { const c = o.contracts[f][n]; return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object, tam: c.evm.deployedBytecode.object.length / 2 }; };
  const r = { registry: g('SupportNetworkRegistry.sol', 'SupportNetworkRegistry'), modulo: g('RecoveryModule.sol', 'RecoveryModule'), fabrica: g('AccountFactory.sol', 'AccountFactory'), cuenta: g('SmartAccount.sol', 'SmartAccount') };
  for (const [k, v] of Object.entries(r)) { console.log(`  ${k.padEnd(9)} ${String(v.tam).padStart(6)} bytes ${v.tam < LIMITE ? 'ok' : 'EXCEDE EIP-170'}`); if (v.tam >= LIMITE) throw new Error(k + ' excede 24576 bytes'); }
  return r;
}

// 3) Argumentos del constructor de la Factory, deducidos del ABI
function argsFabrica(abi) {
  const ctor = abi.find((x) => x.type === 'constructor'); const ins = ctor ? ctor.inputs : [];
  return ins.map((i) => { if (/entry/i.test(i.name) && i.type === 'address') return ENTRYPOINT; throw new Error(`No sé qué pasar a AccountFactory(${i.type} ${i.name}). Dímelo y lo agrego.`); });
}

(async () => {
  console.log(EJ ? 'MODO: DESPLIEGUE REAL en Polygon' : 'MODO: simulación (no se envía nada)');
  parchear(); const C = compilar();
  const argsF = argsFabrica(C.fabrica.abi); console.log('Constructor de AccountFactory:', argsF.length ? argsF.join(', ') : '(sin argumentos)');
  if (!EJ) return console.log('\nTodo compila y cabe. Para desplegar: node activar.js --ejecutar');
  if (!process.env.RPC_URL || !process.env.PRIVATE_KEY) throw new Error('Falta RPC_URL o PRIVATE_KEY en ~/mocoa-deploy/.env');
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const gp = async () => BigInt(await p.send('eth_gasPrice', [])) * 115n / 100n; p.getFeeData = async () => new ethers.FeeData(await gp(), null, null);
  const w = new ethers.Wallet(process.env.PRIVATE_KEY, p);
  console.log('Firmante:', w.address, '| saldo:', ethers.formatEther(await p.getBalance(w.address)), 'POL');
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  const ok = await new Promise((res) => rl.question('Se desplegarán 3 contratos en Polygon Mainnet. Escribe SI para continuar: ', (a) => { rl.close(); res(a.trim() === 'SI'); }));
  if (!ok) return console.log('Cancelado. No se envió nada.');
  async function desplegar(nombre, c, args = []) {
    const f = new ethers.ContractFactory(c.abi, c.bytecode, w); const dep = await f.getDeployTransaction(...args);
    const est = await p.estimateGas({ ...dep, from: w.address });
    const t = await w.sendTransaction({ ...dep, type: 0, gasPrice: await gp(), gasLimit: est * 13n / 10n });
    console.log(`  ${nombre}: tx ${t.hash}`); const r = await t.wait(); if (r.status !== 1) throw new Error(nombre + ' revirtió');
    console.log(`  ${nombre}: ${r.contractAddress}`); return r.contractAddress;
  }
  const registry = await desplegar('SupportNetworkRegistry', C.registry);
  const modulo = await desplegar('RecoveryModule', C.modulo, [registry]);
  const fabrica = await desplegar('AccountFactory v3', C.fabrica, argsF);
  // Verificaciones posteriores
  const m = new ethers.Contract(modulo, ['function network() view returns (address)'], p);
  const enlazado = (await m.network()) === registry;
  for (const [n, a] of [['registry', registry], ['modulo', modulo], ['fabrica', fabrica]]) if ((await p.getCode(a)) === '0x') throw new Error(n + ' sin código');
  console.log('RecoveryModule.network() == registro:', enlazado ? 'sí' : 'NO — revisar');
  // Registro
  const fj = path.join(__dirname, 'deployed-addresses.json'); let j = {}; try { j = JSON.parse(fs.readFileSync(fj, 'utf8')); } catch { /* nuevo */ }
  if (j.accountFactory && !j.accountFactory_v2_DEPRECATED) j.accountFactory_v2_DEPRECATED = j.accountFactory;
  Object.assign(j, { accountFactory: fabrica, supportNetworkRegistry: registry, recoveryModule: modulo, desplegado_v3: new Date().toISOString() });
  fs.writeFileSync(fj, JSON.stringify(j, null, 2));
  const cfg = { FACTORY: fabrica, NETWORK: registry, RECOVERY: modulo }; fs.writeFileSync(path.join(__dirname, 'config-ui.json'), JSON.stringify(cfg, null, 2));
  console.log('\nListo. Direcciones guardadas en deployed-addresses.json y config-ui.json (para config.json de la interfaz):\n', JSON.stringify(cfg, null, 2));
})().catch((e) => { console.error('\nERROR:', e.message); process.exit(1); });
