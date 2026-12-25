// Prueba de la interfaz "busco X" en Chromium con una red simulada (sin cadena real).
const { chromium } = require('playwright');
const { ethers } = require(process.env.ETHERS_PATH || 'ethers');
const fs = require('fs');
const UI = process.env.UI_DIR;
const app = fs.readFileSync(UI + '/app.js', 'utf8');
const ABI = new Function('return ' + app.match(/const ABI = (\{[\s\S]*?\n\});\nconst iface/)[1])();
const all = Object.values(ABI).flat();
const I = new ethers.Interface([...new Set(all)]);
const cfg = JSON.parse(fs.readFileSync(UI + '/config.json', 'utf8')); cfg.BUSCO = true; cfg.NAVIDAD = true;
const YO = '0x00000000000000000000000000000000000000a1', OTRO = '0x00000000000000000000000000000000000000b2';
const ahora = Math.floor(Date.now() / 1000);
const meta = (o) => 'data:application/json;base64,' + Buffer.from(JSON.stringify(o)).toString('base64');
const R = (buyer, precio, status, exp, o) => [buyer, precio, 1, 0, 0, 0, 300, 604800, exp, 5n * 10n ** 18n, status, ethers.ZeroAddress, 0, meta(o)];
const reqs = [
  R(OTRO, 2500000n, 0, ahora + 86400, { titulo: 'Bicicleta usada', descripcion: 'rodada 26', ubicacion: 'Pasto, Centro' }),
  R(YO, 1200000n, 0, ahora + 86400, { titulo: 'Clases de inglés', descripcion: 'online' , digital: true }),
  R(OTRO, 900000n, 1, ahora + 86400, { titulo: 'YA ACEPTADA' }),
  R(OTRO, 800000n, 0, ahora - 100, { titulo: 'VENCIDA AJENA' }),
  R(YO, 700000n, 0, ahora - 100, { titulo: 'Vencida mía' }),
];
const E18 = 10n ** 18n;
const respuesta = (to, data) => {
  const f = I.parseTransaction({ data });
  const n = f.name, a = f.args;
  const out = {
    requestCount: [BigInt(reqs.length)], getRequest: n === 'getRequest' ? [reqs[Number(a[0])]] : null, quoteRequest: [4n * E18], listingCount: [0n], purchaseCount: [0n],
    balanceOf: [100000n * E18], puedeReclamarNavidad: [true], quoteNavidad: [1359n * E18], allowance: [ethers.MaxUint256], getLevel: [1], claimed: [true], getJAGPrice: [14716n, 0n, 0n, 0n, 0n], accrued: [0n],
    getNonce: [0n], getUserOpHash: [ethers.id('h')], status: [0n, ethers.ZeroHash], guardiansOf: [[], 0], recoveryModule: [ethers.ZeroAddress],
    canClaim: [false], puedeReclamar: [false], quote: [3397n * E18],
  }[n];
  if (!out) throw new Error('sin respuesta simulada para ' + n);
  return I.encodeFunctionResult(f.fragment, out);
};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const pg = await ctx.newPage(); const errs = [], dialogos = [], enviados = [], logs = [];
  pg.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 160)); }); pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('dialog', async (d) => { dialogos.push(d.message()); await d.accept(); });
  await pg.addInitScript((yo) => { localStorage.setItem('mocoa.cuenta', JSON.stringify({ address: yo, credentialId: 'x', qx: '1', qy: '2' })); }, YO);
  await pg.route('**/config.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(cfg) }));
  const rpc = async (r) => {
    const body = JSON.parse(r.request().postData()); const uno = (q) => {
      if (q.method === 'eth_call') { try { return { jsonrpc: '2.0', id: q.id, result: respuesta(q.params[0].to, q.params[0].data) }; } catch (e) { logs.push('MOCK: ' + e.message.slice(0, 100)); return { jsonrpc: '2.0', id: q.id, error: { code: -32000, message: String(e.message) } }; } }
      if (q.method === 'eth_chainId') return { jsonrpc: '2.0', id: q.id, result: '0x89' };
      if (q.method === 'eth_getCode') return { jsonrpc: '2.0', id: q.id, result: '0x6001' };
      if (q.method === 'eth_maxPriorityFeePerGas') return { jsonrpc: '2.0', id: q.id, result: '0x1' };
      if (q.method === 'eth_gasPrice') return { jsonrpc: '2.0', id: q.id, result: '0x77359400' };
      if (q.method === 'pimlico_getUserOperationGasPrice') return { jsonrpc: '2.0', id: q.id, error: { code: -1, message: 'no' } };
      if (q.method === 'eth_estimateUserOperationGas') { enviados.push(q.params[0].callData); return { jsonrpc: '2.0', id: q.id, error: { code: -32500, message: 'AA00 revert simulado' } }; }
      return { jsonrpc: '2.0', id: q.id, error: { code: -32601, message: 'no soportado ' + q.method } };
    };
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(Array.isArray(body) ? body.map(uno) : uno(body)) });
  };
  await pg.route(/^https:\/\/(polygon|1rpc|public\.pimlico)/, rpc);
  await pg.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => /polygon|1rpc|pimlico/.test(r.request().url()) ? rpc(r) : r.abort());
  await pg.goto('http://127.0.0.1:8765/index.html'); await pg.waitForTimeout(2500);
  const res = {}; res.log = logs; res.html = await pg.evaluate(() => document.getElementById('lista-busco').innerHTML.slice(0, 300) + ' || ' + document.getElementById('aviso').textContent + ' || ' + document.getElementById('lista').textContent.slice(0,120));
  if (process.env.SOLO_LEER) { console.log(JSON.stringify(res, null, 1)); await b.close(); return; }
  res.secciones = await pg.evaluate(() => ({ seBusca: !document.getElementById('se-busca').hidden, buscar: !document.getElementById('buscar').hidden }));
  res.tarjetas = await pg.$$eval('#lista-busco .card', (c) => c.map((x) => x.innerText.replace(/\n/g, ' | ')));
  res.botones = await pg.$$eval('#lista-busco .card', (c) => c.map((x) => [...x.querySelectorAll('button')].map((y) => y.textContent)));
  res.tipos = await pg.$$eval('#b-tipo option', (o) => o.length);
  // aceptar la ajena -> confirm + callData
  await pg.click('#lista-busco .card:nth-child(3) button'); await pg.waitForTimeout(2500);
  res.dialogoAceptar = dialogos[0]; const cd = enviados[0];
  if (cd) { const ex = new ethers.Interface(['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[])']); const t = ex.parseTransaction({ data: cd }); const datas = t.name === 'execute' ? [t.args[2]] : [...t.args[2]]; res.llamadas = datas.map((d) => { try { const p = I.parseTransaction({ data: d }); return p.name + '(' + p.args.map(String).join(',') + ')'; } catch { return d.slice(0, 10); } }); }
  // cancelar la mía
  enviados.length = 0; await pg.waitForTimeout(500);
  await pg.click('#lista-busco .card:nth-child(2) button'); await pg.waitForTimeout(2500);
  const cd2 = enviados[0]; if (cd2) { const ex = new ethers.Interface(['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[])']); const t = ex.parseTransaction({ data: cd2 }); const datas = t.name === 'execute' ? [t.args[2]] : [...t.args[2]]; res.llamadasCancelar = datas.map((d) => { const p = I.parseTransaction({ data: d }); return p.name + '(' + p.args.map(String).join(',') + ')'; }); }
  // publicar una búsqueda
  enviados.length = 0; await pg.waitForTimeout(500);
  await pg.fill('#b-titulo', 'Guitarra'); await pg.fill('#b-desc', 'acústica'); await pg.fill('#b-cop', '300000'); await pg.fill('#b-ubicacion', 'Pasto'); await pg.selectOption('#b-tipo', '0,1'); await pg.selectOption('#b-dias', '3');
  await pg.click('#b-publicar-busco'); await pg.waitForTimeout(3000);
  res.dialogoPublicar = dialogos[2];
  const cd3 = enviados[0]; if (cd3) { const ex = new ethers.Interface(['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[])']); const t = ex.parseTransaction({ data: cd3 }); const datas = t.name === 'execute' ? [t.args[2]] : [...t.args[2]]; res.llamadasPublicar = datas.map((d) => { const p = I.parseTransaction({ data: d }); if (p.name === 'createRequest') { const n = p.args[0]; return 'createRequest(precio=' + n.priceCOPCents + ',kyc=' + n.kycLevelRequired + ',cat=' + n.category + ',cond=' + n.condition + ',arb=' + n.feeArbitrationBPS + ',entrega=' + n.deliverySeconds + ',vigencia=' + n.validitySeconds + ',meta=' + JSON.parse(Buffer.from(n.metadataURI.split(',')[1], 'base64').toString()).titulo + ')'; } return p.name + '(' + p.args.map(String).join(',') + ')'; }); }
  res.navidad = await pg.evaluate(() => ({ texto: document.getElementById('navidad').textContent, boton: !document.getElementById('b-navidad').hidden }));
  enviados.length = 0; await pg.click('#b-navidad'); await pg.waitForTimeout(2500);
  { const cdN = enviados[0]; if (cdN) { const ex = new ethers.Interface(['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[])']); const t = ex.parseTransaction({ data: cdN }); const datas = t.name === 'execute' ? [t.args[2]] : [...t.args[2]]; res.llamadasNavidad = datas.map((d) => { const p = I.parseTransaction({ data: d }); return p.name + '(' + p.args.map(String).join(',') + ')'; }); } }
  res.errs = errs;
  // con BUSCO apagado no se ve nada
  cfg.BUSCO = false; await pg.reload(); await pg.waitForTimeout(2000);
  cfg.NAVIDAD = false; await pg.reload(); await pg.waitForTimeout(2000);
  res.apagado = await pg.evaluate(() => ({ seBusca: !document.getElementById('se-busca').hidden, buscar: !document.getElementById('buscar').hidden, navidadBoton: !document.getElementById('b-navidad').hidden, navidadTexto: document.getElementById('navidad').textContent }));
  console.log(JSON.stringify(res, (k, v) => typeof v === 'bigint' ? v.toString() : v, 1));
  await b.close();
})();
