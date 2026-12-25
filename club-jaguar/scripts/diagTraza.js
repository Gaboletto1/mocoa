#!/usr/bin/env node
// Mocoa — rastrea la llamada purchase() del anuncio 0 y muestra el árbol de llamadas con el punto exacto del fallo.
// SOLO LEE (debug_traceCall); no envía nada.
'use strict';
const path = require('path'), fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { ethers } = require('ethers');
const A = (s) => ethers.getAddress(s.toLowerCase());
const j = (n) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8')); } catch { return {}; } };
const MARKET = A(j('deployed-v8.json').ClubberMarketplaceV8 || '0x9781AD6C1993dA6fe7b68457F5b30Baf501646B6');
const NOMBRES = { [MARKET]: 'Marketplace v8', [A('0x5149e014810c38883B436F54507C5D839634ffA4')]: 'Escrow V7', [A('0x95C13A4837945a7E1c1b3D2d4c5BBE05C33b7dbD')]: 'RetractWarranty V3',
  [A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94')]: 'JagToken', [A('0x09abf82daD112C17B0668F6ad17F9f4f2340Fe4E')]: 'ReferralRegistry', [A('0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8')]: 'ComplyKYC', [A('0x519EB5229868D133450E89E6E0b6A3ae150B1713')]: 'PriceRegistry' };
const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
const buyer = new ethers.Wallet(process.env.TEST_PRIVATE_KEY, p);
const lid = Number(process.argv[2] || 0);
const data = new ethers.Interface(['function purchase(uint256,uint256,uint256,uint256) returns (uint256)']).encodeFunctionData('purchase', [lid, 300n, 604800n, ethers.parseEther('75')]);
const nom = (a) => { try { return NOMBRES[A(a)] || a; } catch { return a; } };
const pinta = (c, d = 0) => {
  const sel = (c.input || '0x').slice(0, 10);
  console.log('  '.repeat(d) + `${c.type} → ${nom(c.to)} [${sel}]` + (c.error ? `   ✗ ${c.error}${c.revertReason ? ' · ' + c.revertReason : ''}${c.output && c.output !== '0x' ? ' · salida ' + c.output.slice(0, 74) : ''}` : '   ✓') + `  gas ${parseInt(c.gasUsed || '0x0', 16)}`);
  for (const s of c.calls || []) pinta(s, d + 1);
};
(async () => {
  try {
    const t = await p.send('debug_traceCall', [{ from: buyer.address, to: MARKET, data, gas: '0x5B8D80' }, 'latest', { tracer: 'callTracer' }]);
    pinta(t);
  } catch (e) { console.log('Tu RPC no admite debug_traceCall:', e.shortMessage || e.message); }
})();
