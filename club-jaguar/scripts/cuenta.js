#!/usr/bin/env node
// Mocoa — ficha completa de una dirección en UN comando (solo lectura): estado (estadoCuenta.js) + movimientos de JAG con contrapartes etiquetadas.
// Uso: node cuenta.js <wallet>       Requiere estadoCuenta.js en la misma carpeta y RPC_URL en .env (como los demás scripts).
// Movimientos: API pública de Blockscout (sin llave). Etiquetas propias: etiquetas.json opcional {"0xdireccion":"texto"}.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ethers } = require('ethers');

const JAG = '0x3f216063e9EF667583fb4eA8A9677d6e532ebB94';
// [inicio, fin, etiqueta] — se compara sin mayúsculas; sirve para direcciones completas y para las que solo conocemos por extremos.
const ET = [
  [JAG, null, 'Token JAG'],
  ['0xAabd0aeBA6249fca5E398073791624EAF881Ef0E', null, 'GABRIEL · deployer'],
  ['0x8C1937879EEfE31a1B5Df7a45482f46045135E18', null, 'GABRIEL · wallet de pruebas Clubber'],
  ['0xDdDa62b4523C386279872Feb50f518fEBFB2897C', null, 'GABRIEL · árbitro de pruebas'],
  ['0xB6E539A0', 'Df70', 'GABRIEL · cuenta de pruebas'],
  ['0xec6d6A90', '8563', 'GABRIEL · MetaMask Clubber'],
  ['0x9AC71896', '1dCA', 'GABRIEL · cuenta passkey'],
  ['0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3', null, 'Reserva (70K JAG)'],
  ['0xa9F8090017c706360386AFc3895416fc80091963', null, 'Custodio externo (354K JAG)'],
  ['0x0000000000000000000000000000000000000000', null, 'MINT / quema'],
  ['0x0E28D6104b009F0050404A8FD91b09eA858F54D3', null, 'WelcomeModule V1 (obsoleto)'],
  ['0xbA1AFfb220821ddcF5f7b00839016EF0a517C186', null, 'ReferralRegistry V1 (obsoleto)'],
  ['0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E', null, 'ReferralRegistry V2'],
  ['0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', null, 'ComplyKYC'],
  ['0xc6E14Ad7e46503a9708E0B530E941f0Ef78ea884', null, 'Premios V2 (FirstListingRewardV2)'],
  ['0xD478B9a53b07D0701E5749c418bc24D210eF5A84', null, 'Paymaster V3'],
  ['0xAFD0542B6475cae646F4112677216095c2681604', null, 'Paymaster V2 (atacado, retirado)'],
  ['0x0000000071727De22E5E9d8BAf0edAc6f37da032', null, 'EntryPoint 4337 v0.7'],
  ['0x5Acd2Cfe3Cc704c86251867693d1e6178d1232Df', null, 'AccountFactory v3'],
  ['0xD35fBE2fa15A86531a79eBBaF08b32392ea32f6a', null, 'AccountFactory v2'],
  ['0x41Eb9c1125b6ff204e73DC4CCb1247F2140B216f', null, 'AccountFactory v1'],
  ['0xf22d2A2ecd5ebEB77a2004BA6a01749215f9E993', null, 'ClubberMarketplace v2 (obsoleto)'],
  ['0xE87999803F2bb7546264Eda23e9873d29A0CE769', null, 'ClubberMarketplace v2b (obsoleto)'],
  ['0xD18C2645c72F7B58A8D2e25CAe4A57B0A37390c8', null, 'ClubberMarketplace v3 (obsoleto)'],
  ['0x4ffB4A05037BB1529D436407f9ef2c81d58f4a8a', null, 'ClubberMarketplace v4 (obsoleto)'],
  ['0x9E8d', '96c3', 'Escrow V5 (obsoleto)'],
  ['0xea157609889490c8a1ab2041e21D346e4E089584', null, 'Escrow V6'],
  ['0x78DD915731228B8E790DDe6e11AB25032F60F719', null, 'ArbitrationV4'],
  ['0x691c5E5c23912919723bE8D46BF0869b0DeB2B0E', null, 'AppealRegistry'],
];
let propias = {};
try { propias = JSON.parse(fs.readFileSync(path.join(__dirname, 'etiquetas.json'), 'utf8')); } catch { /* opcional */ }
const etiqueta = (a) => {
  const x = a.toLowerCase();
  for (const [k, v] of Object.entries(propias)) if (k.toLowerCase() === x) return v;
  for (const [i, f, t] of ET) {
    const ii = i.toLowerCase();
    if (f === null ? x === ii : (x.startsWith(ii) && x.endsWith(f.toLowerCase()))) return t;
  }
  return null;
};
const corta = (a) => a.slice(0, 8) + '…' + a.slice(-6);

console.log('cuenta v3');
let w;
try { w = ethers.getAddress(process.argv[2] || ''); } catch { console.error('✗ Uso: node cuenta.js <wallet>'); process.exit(1); }

// 1) Estado (reutiliza estadoCuenta.js)
try { console.log(execFileSync(process.execPath, [path.join(__dirname, 'estadoCuenta.js'), w], { encoding: 'utf8' }).replace(/^estadoCuenta v1\n/, '')); }
catch (e) { console.log('(estado no disponible: ' + String(e.stderr || e.message).trim().slice(0, 160) + ')'); }

// 2) Movimientos de JAG
const TOPIC = ethers.id('Transfer(address,address,uint256)');
const DESDE = 90500000; // antes de crearse el token no hay eventos
async function viaBlockscout() {
  const items = [];
  const base = `https://polygon.blockscout.com/api/v2/addresses/${w}/token-transfers?type=ERC-20&token=${JAG}`;
  let url = base;
  for (let pag = 0; pag < 10 && url; pag++) {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('Blockscout ' + r.status);
    const j = await r.json();
    items.push(...(j.items || []));
    const n = j.next_page_params;
    url = n ? base + '&' + new URLSearchParams(Object.fromEntries(Object.entries(n).map(([k, v]) => [k, String(v)]))) : null;
  }
  return items.reverse();
}
async function viaEtherscan() {
  require('dotenv').config({ quiet: true });
  const k = process.env.ETHERSCAN_API_KEY;
  if (!k) throw new Error('sin ETHERSCAN_API_KEY en .env');
  const r = await fetch(`https://api.etherscan.io/v2/api?chainid=137&module=account&action=tokentx&contractaddress=${JAG}&address=${w}&startblock=0&endblock=99999999&sort=asc&apikey=${k}`);
  const j = await r.json();
  if (j.status !== '1' && !Array.isArray(j.result)) throw new Error('Etherscan: ' + (j.result || j.message));
  return (Array.isArray(j.result) ? j.result : []).map((x) => ({
    from: { hash: x.from }, to: { hash: x.to }, total: { value: x.value, decimals: Number(x.tokenDecimal || 18) },
    timestamp: new Date(Number(x.timeStamp) * 1000).toISOString()
  }));
}
async function viaRpc() {
  require('dotenv').config({ quiet: true });
  const urls = [process.env.RPC_URL, 'https://polygon.drpc.org'].filter(Boolean);
  const provs = urls.map((u) => new ethers.JsonRpcProvider(u, 137, { staticNetwork: true }));
  const pad = ethers.zeroPadValue(w, 32);
  const alto = await provs[0].getBlockNumber();
  const tramos = [];
  const logs = [];
  let ultimoErr = '';
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const pedir = async (filtro, desde, hasta, paso) => {
    for (let b = desde; b <= hasta;) {
      const e = Math.min(b + paso - 1, hasta);
      let ok = false;
      for (let intento = 0; intento < 3 && !ok; intento++) {
        for (const p of provs) {
          try { logs.push(...(await p.getLogs({ address: JAG, topics: filtro, fromBlock: b, toBlock: e }))); ok = true; break; }
          catch (err) { ultimoErr = String(err.shortMessage || err.message).slice(0, 160); }
        }
        if (!ok) await dormir(1500 * (intento + 1));
      }
      if (ok) b = e + 1;
      else if (paso > 500) paso = Math.floor(paso / 2);
      else throw new Error('ningún RPC acepta getLogs. Último error: ' + ultimoErr);
    }
  };
  process.stdout.write('  (leyendo eventos desde el RPC; puede tardar un minuto)\n');
  const N = 2, tam = Math.ceil((alto - DESDE) / N);
  for (const filtro of [[TOPIC, pad], [TOPIC, null, pad]]) {
    const hilos = [];
    for (let i = 0; i < N; i++) hilos.push(pedir(filtro, DESDE + i * tam, Math.min(DESDE + (i + 1) * tam - 1, alto), 200000));
    await Promise.all(hilos);
  }
  const vistos = new Set(), items = [], cacheB = {};
  logs.sort((x, y) => x.blockNumber - y.blockNumber || x.index - y.index);
  for (const l of logs) {
    const k = l.transactionHash + ':' + l.index;
    if (vistos.has(k)) continue;
    vistos.add(k);
    if (!(l.blockNumber in cacheB)) { try { cacheB[l.blockNumber] = (await provs[0].getBlock(l.blockNumber)).timestamp; } catch { cacheB[l.blockNumber] = 0; } }
    items.push({
      from: { hash: '0x' + l.topics[1].slice(26) }, to: { hash: '0x' + l.topics[2].slice(26) },
      total: { value: BigInt(l.data).toString(), decimals: 18 },
      timestamp: cacheB[l.blockNumber] ? new Date(cacheB[l.blockNumber] * 1000).toISOString() : ''
    });
  }
  return items;
}
(async () => {
  let items;
  try { items = await viaBlockscout(); }
  catch (e1) {
    console.log('(Blockscout: ' + (e1.message || e1) + ')');
    try { items = await viaEtherscan(); }
    catch (e2) { console.log('(Etherscan: ' + (e2.message || e2) + '; uso tu RPC)'); items = await viaRpc(); }
  }
  let ent = 0, sal = 0;
  console.log(`Movimientos de JAG (${items.length}):`);
  for (const t of items) {
    const de = ethers.getAddress(t.from.hash), a = ethers.getAddress(t.to.hash);
    const entra = a === w;
    const otro = entra ? de : a;
    const monto = Number(ethers.formatUnits(t.total?.value ?? '0', Number(t.total?.decimals ?? 18)));
    entra ? (ent += monto) : (sal += monto);
    const fecha = (t.timestamp || t.block_timestamp || '').slice(0, 16).replace('T', ' ');
    const cont = etiqueta(otro) || ((entra ? t.from : t.to).is_contract ? 'contrato sin etiquetar' : 'sin etiqueta');
    console.log(`  ${fecha}  ${entra ? 'IN ' : 'OUT'}  ${String(monto).padStart(10)}  ${entra ? 'de' : 'a '} ${otro}  ${cont}`);
  }
  console.log(`Total entró ${ent} · salió ${sal} · neto ${ent - sal}`);
  console.log('(contrapartes sin etiqueta: agrégalas en etiquetas.json como {"0x...":"texto"})');
})().catch((e) => { console.error('✗ Movimientos no disponibles: ' + (e.message || e)); process.exit(1); });
