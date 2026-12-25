#!/usr/bin/env node
// Mocoa — diagnóstico de la compra que revirtió. SOLO LEE (eth_call); no envía nada.
'use strict';
const path = require('path'), fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { ethers } = require('ethers');
const A = (s) => ethers.getAddress(s.toLowerCase());
const j = (n) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8')); } catch { return {}; } };
const MARKET = A(j('deployed-v8.json').ClubberMarketplaceV8 || '0x9781AD6C1993dA6fe7b68457F5b30Baf501646B6');
const V3 = A(j('deployed-retracto.json').RetractWarranty || '0x95C13A4837945a7E1c1b3D2d4c5BBE05C33b7dbD');
const ESCROW = A('0x5149e014810c38883B436F54507C5D839634ffA4'), JAG = A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94');
const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
const buyer = new ethers.Wallet(process.env.TEST_PRIVATE_KEY, p);
const q = async (label, addr, sig, args = []) => { try { const r = await new ethers.Contract(addr, [sig], p)[sig.match(/function (\w+)/)[1]](...args); console.log(label.padEnd(44), String(r)); return r; } catch (e) { console.log(label.padEnd(44), 'ERROR', e.shortMessage || e.message); } };
(async () => {
  await q('Escrow.holdModule()', ESCROW, 'function holdModule() view returns (address)');
  console.log('  (V3 desplegado)'.padEnd(44), V3);
  await q('Marketplace.holdModule()', MARKET, 'function holdModule() view returns (address)');
  await q('Escrow.authorizedOperators(marketplace v8)', ESCROW, 'function authorizedOperators(address) view returns (bool)', [MARKET]);
  await q('V3.escrow()', V3, 'function escrow() view returns (address)');
  await q('V3.paused()', V3, 'function paused() view returns (bool)');
  await q('Escrow.paused()', ESCROW, 'function paused() view returns (bool)');
  await q('Marketplace.listingCount()', MARKET, 'function listingCount() view returns (uint256)');
  const n = await new ethers.Contract(MARKET, ['function listingCount() view returns (uint256)'], p).listingCount();
  const lid = n - 1n;
  await q('Marketplace.quote(último anuncio)', MARKET, 'function quote(uint256) view returns (uint256)', [lid]);
  await q('JAG.allowance(compradora → marketplace)', JAG, 'function allowance(address,address) view returns (uint256)', [buyer.address, MARKET]);
  await q('JAG.balanceOf(compradora)', JAG, 'function balanceOf(address) view returns (uint256)', [buyer.address]);
  const E = ESCROW;
  await q('Escrow.unallocated() (debe ser 0)', E, 'function unallocated() view returns (uint256)');
  await q('Escrow.committed()', E, 'function committed() view returns (uint256)');
  await q('JAG.balanceOf(Escrow)', JAG, 'function balanceOf(address) view returns (uint256)', [E]);
  await q('Escrow.feeTotalBps()', E, 'function feeTotalBps() view returns (uint256)');
  await q('Escrow.FEE_ARB_MIN_BPS()', E, 'function FEE_ARB_MIN_BPS() view returns (uint256)');
  await q('Escrow.FEE_ARB_MAX_BPS()', E, 'function FEE_ARB_MAX_BPS() view returns (uint256)');
  await q('Escrow.MIN_DELIVERY_TIME()', E, 'function MIN_DELIVERY_TIME() view returns (uint256)');
  await q('Escrow.MAX_DELIVERY_TIME()', E, 'function MAX_DELIVERY_TIME() view returns (uint256)');
  await q('Escrow.referral()', E, 'function referral() view returns (address)');
  const mk = new ethers.Contract(MARKET, ['function purchase(uint256,uint256,uint256,uint256) returns (uint256)'], buyer);
  try { await mk.purchase.staticCall(lid, 300n, 604800n, ethers.parseEther('75'), { gasLimit: 8_000_000n }); console.log('purchase (simulada con 8M de gas): OK, no revierte → era el límite de gas'); }
  catch (e) { console.log('purchase (simulada con 8M de gas): REVIERTE · razón:', e.reason || '(sin texto)', '· dato:', e.data || e.info?.error?.data || '(vacío)', '·', e.shortMessage || e.message); }
})().catch((e) => console.error('✗', e.shortMessage || e.message));
