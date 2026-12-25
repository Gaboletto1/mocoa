#!/usr/bin/env node
// Mocoa — revisión de solo lectura tras una publicación: premio, anuncios, Reserva y cuadre del Escrow. No envía nada.
// Uso (en ~/mocoa-deploy): node revisar.js [0x<cuenta>]
'use strict';
require('dotenv').config();
const { ethers } = require('ethers');
const A = (s) => ethers.getAddress(s.toLowerCase());
const C = {
  JAG: A('0x3f216063e9EF667583fb4eA8A9677d6e532ebB94'), MARKET: A('0xBf9200d00eBE6583b3BbCa246dBA0e937C7600F4'),
  REWARD: A('0x0dFD5Feb8B8b183324de4b5f3eF09e88Fd4Ae739'), RESERVA: A('0x54E1E4f638E8B4Cc3dfe01a68E3D3742FE1001b3'),
  ESCROW: A('0x5149e014810c38883B436F54507C5D839634ffA4'), RETRACT: A('0xb6B2716347cb836C4E17225498a04caebd43c960'),
};
// Direcciones vigentes: las que dejaron los scripts de despliegue en esta carpeta (si existen)
const leer = (f, k) => { try { return A(JSON.parse(require('fs').readFileSync(f, 'utf8'))[k]); } catch { return null; } };
C.MARKET = leer('deployed-v8.json', 'ClubberMarketplaceV8') || C.MARKET; C.REWARD = leer('deployed-recompensa.json', 'FirstListingReward') || C.REWARD; C.RETRACT = leer('deployed-retracto.json', 'RetractWarranty') || C.RETRACT;
const yo = A(process.argv[2] || '0x9AC71896E96d4cfF3D04C9830e152844d7571dCA');
const fmt = (v) => Number(ethers.formatUnits(v, 18)).toLocaleString('es-CO', { maximumFractionDigits: 4 });
(async () => {
  if (!process.env.RPC_URL) { console.error('✗ Falta RPC_URL en .env'); process.exit(1); }
  const p = new ethers.JsonRpcProvider(process.env.RPC_URL, 137, { staticNetwork: true });
  const c = (a, abi) => new ethers.Contract(a, abi, p);
  const jag = c(C.JAG, ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)']);
  const rw = c(C.REWARD, ['function claimed(address) view returns (bool)', 'function puedeReclamar(address) view returns (bool)', 'function quote() view returns (uint256)']);
  const mk = c(C.MARKET, ['function listingCount() view returns (uint256)', 'function purchaseCount() view returns (uint256)',
    'function listings(uint256) view returns (address seller,uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,bool requiresWarning,bool active,uint256 stock,string metadataURI)']);
  console.log('Cuenta:', yo);
  console.log('  JAG:', fmt(await jag.balanceOf(yo)));
  try { console.log('  premio por publicar ya cobrado (claimed):', await rw.claimed(yo), '· puede reclamar de nuevo:', await rw.puedeReclamar(yo)); } catch (e) { console.log('  (no pude leer el módulo de premios:', e.shortMessage || e.message, ')'); }
  try { console.log('  premio hoy:', fmt(await rw.quote()), 'JAG'); } catch { /* sin tasa */ }
  console.log('Reserva:', fmt(await jag.balanceOf(C.RESERVA)), 'JAG · aprobado al módulo:', (await jag.allowance(C.RESERVA, C.REWARD)) > 10n ** 30n ? 'ilimitado' : fmt(await jag.allowance(C.RESERVA, C.REWARD)));
  const nl = Number(await mk.listingCount()), np = Number(await mk.purchaseCount());
  console.log(`Marketplace: ${nl} anuncios, ${np} compras`);
  for (let i = Math.max(0, nl - 5); i < nl; i++) {
    const l = await mk.listings(i); let meta = {}; try { const u = l.metadataURI; meta = JSON.parse(u.startsWith('data:') ? Buffer.from(u.split(',')[1], 'base64').toString() : '{}'); } catch { /* ipfs u otro */ }
    console.log(`  #${i} ${l.seller === yo ? '(tuyo) ' : ''}${meta.titulo || '(sin título legible)'} · $${Number(l.priceCOPCents) / 100} COP · quedan ${l.stock} · ${l.active ? 'activo' : 'inactivo'} · cat ${l.category} cond ${l.condition}${meta.ubicacion ? ' · 📍 ' + meta.ubicacion : ''}`);
  }
  const es = c(C.ESCROW, ['function unallocated() view returns (uint256)', 'function holdModule() view returns (address)', 'function authorizedOperators(address) view returns (bool)']);
  try { console.log('Escrow: sin asignar =', fmt(await es.unallocated()), 'JAG (debe ser 0) · retracto:', (await es.holdModule()) === C.RETRACT ? 'vigente ✓' : 'OTRO ✗', '· marketplace operador:', await es.authorizedOperators(C.MARKET)); } catch (e) { console.log('Escrow: no pude leer (', e.shortMessage || e.message, ')'); }
})().catch((e) => { console.error('✗', e.shortMessage || e.message); process.exit(1); });
