#!/usr/bin/env node
// Mocoa — oráculo de la TRM. Lee la TRM oficial (datos.gov.co, dataset 32sa-8pi3, Superfinanciera)
// y la publica en el PriceRegistry con updateTRM. Sin --ejecutar solo lee y muestra lo que haría.
'use strict';
const { ethers } = require('ethers');
const EJ = process.argv.includes('--ejecutar');
const REGISTRY = '0x519EB5229868D133450E89E6E0b6A3ae150B1713';
const RPCS = (process.env.RPC_URLS || 'https://polygon-rpc.com,https://polygon-bor-rpc.publicnode.com').split(',').map((s) => s.trim()).filter(Boolean);
const hoy = new Date().toISOString().slice(0, 10);
const URL_TRM = process.env.TRM_URL || 'https://www.datos.gov.co/resource/32sa-8pi3.json?' +
  `$where=${encodeURIComponent(`vigenciadesde <= '${hoy}T23:59:59'`)}&$order=${encodeURIComponent('vigenciadesde DESC')}&$limit=1`;
const fallo = (m) => { console.error('✗ ' + m); process.exit(1); };

async function leerTRM() {
  const r = await fetch(URL_TRM, { headers: { accept: 'application/json' } });
  if (!r.ok) fallo(`La fuente respondió ${r.status}`);
  const filas = await r.json();
  if (!Array.isArray(filas) || !filas.length) fallo('La fuente no devolvió ninguna TRM');
  const f = filas[0];
  const valor = Number(String(f.valor ?? f.value).replace(',', '.'));
  if (!Number.isFinite(valor) || valor < 1500 || valor > 8000) fallo(`TRM fuera de rango razonable (1.500–8.000): ${f.valor ?? f.value}`);
  const hasta = f.vigenciahasta ? Date.parse(f.vigenciahasta) : NaN;
  if (Number.isFinite(hasta) && hasta < Date.now() - 36 * 3600 * 1000) fallo(`La TRM de la fuente está vencida (vigente hasta ${f.vigenciahasta})`);
  return { valor, desde: f.vigenciadesde, hasta: f.vigenciahasta };
}

(async () => {
  const t = await leerTRM();
  const centavos = BigInt(Math.round(t.valor * 100));
  console.log(`TRM oficial: ${t.valor} COP/USD (vigente desde ${t.desde} hasta ${t.hasta}) → ${centavos} centavos`);
  if (!EJ) { console.log('Simulación: no se envió nada. Usa --ejecutar para publicar.'); return; }
  if (!process.env.TRM_ORACLE_KEY) fallo('Falta TRM_ORACLE_KEY');
  let ultimo;
  for (const url of RPCS) {
    try {
      const p = new ethers.JsonRpcProvider(url, 137, { staticNetwork: true });
      const gp = (BigInt(await p.send('eth_gasPrice', [])) * 115n) / 100n;
      p.getFeeData = async () => new ethers.FeeData(gp, null, null);
      const w = new ethers.Wallet(process.env.TRM_ORACLE_KEY, p);
      const c = new ethers.Contract(REGISTRY, ['function updateTRM(uint256)'], w);
      const est = await c.updateTRM.estimateGas(centavos); // si el rol o una regla del contrato lo impide, falla aquí
      const tx = await c.updateTRM(centavos, { type: 0, gasPrice: gp, gasLimit: (est * 13n) / 10n });
      console.log('tx', tx.hash); const rc = await tx.wait();
      if (rc.status !== 1) fallo('La transacción revirtió');
      console.log('✓ TRM publicada'); return;
    } catch (e) { ultimo = e; console.error(`RPC ${url}: ${e.shortMessage || e.message}`); }
  }
  fallo('No se pudo publicar con ningún RPC: ' + (ultimo?.shortMessage || ultimo?.message));
})().catch((e) => fallo(e.shortMessage || e.message));
