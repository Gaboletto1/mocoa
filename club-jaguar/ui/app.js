// Club Jaguar — interfaz mínima. Sin servidor: todo se firma en el dispositivo con la passkey.
import { crearPasskey, firmar, encodeAssertion, _util, entrarConClave, entrarConPasskey, desbloquearLlaveLocal, firmarLocal, llaveLocalAbierta, llaveLocalSoportada } from './passkey.js';
const { ethers } = window;
const $ = (id) => document.getElementById(id);
let C, ACC = null, provider;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } } };

const ABI = {
  pr: ['function getJAGPrice() view returns (uint256,uint256,uint256,uint256,uint256)'],
  jag: ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)'],
  kyc: ['function getLevel(address) view returns (uint8)'],
  wm: ['function canClaim(address) view returns (bool)', 'function claimed(address) view returns (bool)', 'function welcome(address referrer)'],
  fac: ['function createAccount(bytes,bytes32) returns (address)', 'function getAddress(bytes,bytes32) view returns (address)'],
  acc: ['function execute(address,uint256,bytes)', 'function executeBatch(address[],uint256[],bytes[])', 'function recoveryModule() view returns (address)', 'function queueRecoveryModule(address)', 'function applyRecoveryModule()'],
  reg: ['function setGuardians(address[],uint8)', 'function guardiansOf(address) view returns (address[],uint8)'],
  rec: ['function approve(address,bytes)', 'function execute(address)', 'function cancel()', 'function status(address) view returns (uint64 readyAt, bytes32 keyHash)', 'function cands(address,bytes32) view returns (uint64 first,uint32 epoch,uint8 count,bytes key)'],
  ep: ['function getNonce(address,uint192) view returns (uint256)', 'function getUserOpHash((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)) view returns (bytes32)'],
  es: ['function markDelivered(uint256)', 'function getCore(uint256) view returns (address buyer,address realBuyer,address seller,uint256 amount,uint256 sellerAmount,uint256 feeProtocol,uint256 feeSocial,uint256 feeArbitration,uint8 status,uint8 kycRequired)'],
  rt: ['function terms(uint256) view returns (uint8 condition,bool retractAllowed,uint256 extraWarranty,uint256 retractDeadline,uint256 returnDeadline,uint256 warrantyDeadline,uint256 arbFeeBase,uint8 phase)', 'function retract(uint256,bytes32)', 'function claimAfterRetract(uint256)', 'function retractService(uint256,bytes32)', 'function settlePreRetract(uint256)', 'function preRetracted(uint256) view returns (bool)'],
  sf: ['function balanceEmprendimientos() view returns (uint256)', 'function balanceAmazonia() view returns (uint256)', 'function balanceHabitantes() view returns (uint256)', 'function totalReceived() view returns (uint256)', 'function totalDistributed() view returns (uint256)'],
  rr: ['function accrued(address) view returns (uint256)', 'function withdraw()', 'function referredBy(address) view returns (address)'],
  rw: ['function claim(uint256) returns (uint256)', 'function puedeReclamar(address) view returns (bool)', 'function puedeReclamarVenta(uint256,address) view returns (bool)', 'function claimSale(uint256) returns (uint256)', 'function quote() view returns (uint256)', 'function puedeReclamarCompra(uint256,address) view returns (bool)', 'function claimBuy(uint256) returns (uint256)',
    'function puedeReclamarNavidad(address) view returns (bool)', 'function claimNavidad() returns (uint256)', 'function quoteNavidad() view returns (uint256)'],
  mk: ['function updateListing(uint256 listingId,uint256 priceCOPCents,uint256 stock,string metadataURI,bool active)', 'function createListing(uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,bool requiresWarning,uint256 quantity,string metadataURI) returns (uint256)',
    'function purchase(uint256 listingId,uint256 feeArbitrationBPS,uint256 deliverySeconds,uint256 maxPriceJAG) returns (uint256)',
    'function quote(uint256) view returns (uint256)',
    'function listings(uint256) view returns (address seller,uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,bool requiresWarning,bool active,uint256 stock,string metadataURI)',
    'function confirmReceipt(uint256)', 'function disputePurchase(uint256)', 'function claimItem(uint256)', 'function acknowledgeWarning(uint256)',
    'function listingCount() view returns (uint256)', 'function purchaseCount() view returns (uint256)', 'function uri(uint256) view returns (string)',
    'function purchases(uint256) view returns (uint256 listingId,address buyer,uint256 escrowTxId,bool claimed,uint256 priceJAG)',
    // v8: anuncios de compra ("busco X")
    'function createRequest((uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,uint256 feeArbitrationBPS,uint256 deliverySeconds,uint256 validitySeconds,string metadataURI) n) returns (uint256)',
    'function acceptRequest(uint256) returns (uint256)', 'function cancelRequest(uint256)',
    'function getRequest(uint256) view returns ((address buyer,uint256 priceCOPCents,uint8 kycLevelRequired,uint8 category,uint8 condition,uint256 extendedWarrantyDays,uint256 feeArbitrationBPS,uint256 deliverySeconds,uint256 expiresAt,uint256 deposit,uint8 status,address seller,uint256 purchaseId,string metadataURI))',
    'function requestCount() view returns (uint256)', 'function quoteRequest(address,uint256,uint256) view returns (uint256)'],
};
const iface = Object.fromEntries(Object.entries(ABI).map(([k, v]) => [k, new ethers.Interface(v)]));


// ── Diálogos propios: los navegadores internos (Instagram, Facebook…) bloquean confirm() y prompt() y devuelven "cancelado" sin mostrar nada ──
function modal(texto, { campo = false, def = '', tipo = 'text' } = {}) {
  return new Promise((ok) => {
    const f = document.createElement('div'); f.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:99;display:flex;align-items:center;justify-content:center;padding:16px';
    const c = document.createElement('div'); c.className = 'card'; c.style.cssText = 'max-width:420px;width:100%;max-height:90vh;overflow:auto';
    const p = document.createElement('p'); p.style.whiteSpace = 'pre-wrap'; p.textContent = texto; c.append(p);
    let i = null; if (campo) { i = document.createElement('input'); i.type = tipo; i.value = def; i.autocomplete = tipo === 'password' ? 'current-password' : 'off'; c.append(i); }
    const cerrar = (v) => { f.remove(); ok(v); };
    const a = Object.assign(document.createElement('button'), { textContent: 'Aceptar', onclick: () => cerrar({ ok: true, valor: i ? i.value : '' }) });
    const b = Object.assign(document.createElement('button'), { textContent: 'Cancelar', onclick: () => cerrar({ ok: false, valor: '' }) });
    c.append(a, b); f.append(c); document.body.append(f); if (i) i.focus();
  });
}
const dialogoSi = async (t) => (await modal(t)).ok;
const pedir = async (t, def = '', tipo = 'text') => { const r = await modal(t, { campo: true, def, tipo }); return r.ok ? r.valor : null; };


// Navegadores internos (Instagram, Facebook, TikTok…): no admiten llaves de acceso y guardan los datos aparte de Chrome.
(() => {
  if (!/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Snapchat|Line\//i.test(navigator.userAgent)) return;
  const el = document.getElementById('inapp'); if (!el) return;
  el.append(document.createTextNode('Estás en el navegador interno de otra app. Para crear o usar tu cuenta con seguridad, abre este enlace en Chrome: toca los tres puntos ⋮ y elige "Abrir en el navegador". Tu cuenta queda guardada en el navegador donde la creas. '),
    Object.assign(document.createElement('button'), { textContent: 'Copiar enlace', onclick: () => { try { navigator.clipboard.writeText(location.href); } catch { /* sin portapapeles */ } } }));
  el.hidden = false;
})();

// ── Lectura con respaldo entre RPCs ──
async function rd(addr, k, m, args = []) {
  let err;
  for (const u of C.RPCS) { try { return await new ethers.Contract(addr, ABI[k], new ethers.JsonRpcProvider(u, 137, { staticNetwork: true }))[m](...args); } catch (e) { err = e; } }
  throw err;
}
async function rpc(method, params) {
  let err;
  for (const u of C.RPCS) { try { return await new ethers.JsonRpcProvider(u, 137, { staticNetwork: true }).send(method, params); } catch (e) { err = e; } }
  throw err;
}
const fmt = (v) => Number(ethers.formatUnits(v, 18)).toLocaleString('es-CO', { maximumFractionDigits: 3 });
const aviso = (t, tipo = 'info') => { const n = $('aviso'); n.textContent = t; n.className = 'aviso ' + tipo; n.hidden = !t; };

// ── Cuenta ──
const pubBytes = (qx, qy) => ethers.AbiCoder.defaultAbiCoder().encode(['uint256', 'uint256'], [qx, qy]);
const saltDe = (credId) => ethers.keccak256(ethers.toUtf8Bytes('mocoa:' + credId));
async function direccion(p) { return rd(C.FACTORY, 'fac', 'getAddress(bytes,bytes32)', [pubBytes(BigInt(p.qx), BigInt(p.qy)), saltDe(p.credentialId)]); }

// Traduce los errores de WebAuthn (que el navegador redacta en inglés y sin detalle, por privacidad) a pasos concretos.
function errorPasskey(e) {
  const n = (e && e.name) || '';
  if (n === 'NotAllowedError') return 'No se pudo crear la cuenta. Revisa esto y vuelve a tocar "Crear mi cuenta": 1) tu teléfono debe tener bloqueo de pantalla activado (huella, rostro, PIN o patrón); 2) abre este enlace en Chrome, no dentro de WhatsApp, Instagram u otra app; 3) cuando aparezca el aviso del teléfono, acéptalo y confirma con tu huella o PIN sin cancelarlo.';
  if (n === 'UnknownError' || /credential manager/i.test((e && e.message) || '')) return 'Tu teléfono no tiene un gestor de llaves de acceso disponible. Para crear la cuenta: 1) activa el bloqueo de pantalla (huella, PIN o patrón); 2) inicia sesión con una cuenta de Google en el teléfono y deja activo el Gestor de contraseñas de Google (Ajustes > Google > Autocompletar > Servicio de Google); 3) actualiza Chrome y Google Play Services desde Play Store; 4) reinicia el teléfono y vuelve a tocar "Crear mi cuenta". Si sigue igual, prueba con otro teléfono.';
  if (n === 'NotSupportedError') return 'Este teléfono o navegador no admite cuentas con huella o PIN. Prueba con Chrome actualizado y con Google Play Services al día.';
  if (n === 'SecurityError') return 'Abre la página desde el enlace original (gaboletto1.github.io) para poder crear tu cuenta.';
  if (n === 'InvalidStateError') return 'Ya existe una cuenta en este dispositivo. Recarga la página.';
  return 'No se pudo crear la cuenta: ' + ((e && e.message) || e);
}
// El Club es solo por invitación: para crear una cuenta nueva hace falta el enlace de un Clubber verificado (?ref=). Entrar a una cuenta que ya existe no lo pide.
const refInvitacion = () => { const r = store.get('mocoa.ref') || new URLSearchParams(location.search).get('ref'); return ethers.isAddress(r || '') ? r : null; };
async function invitacionValida() {
  // Se prueba primero el enlace guardado (el primero que abrió) y, si ese no es de un Clubber verificado, el de esta visita: así un enlace malo no la deja bloqueada.
  const url = new URLSearchParams(location.search).get('ref'), guardado = store.get('mocoa.ref');
  const cand = [guardado, url].filter((x, k, a) => ethers.isAddress(x || '') && a.indexOf(x) === k);
  if (!cand.length) { aviso('El Club es solo por invitación. Pide el enlace a quien te invitó y ábrelo en este navegador.', 'error'); return false; }
  for (const r of cand) {
    let nivel; try { nivel = Number(await rd(C.KYC || '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', 'kyc', 'getLevel', [r])); } catch { aviso('No pude comprobar tu invitación ahora. Reintenta en un momento.', 'error'); return false; }
    if (nivel >= 1) { store.set('mocoa.ref', r); return true; }
  }
  aviso('Ese enlace no es de un Clubber verificado. Pide uno válido a quien te invitó.', 'error'); return false;
}
async function crearCuenta() {
  if (!(await invitacionValida())) return;
  if (!C.FACTORY || !C.RP_ID) return aviso('Esta versión aún no está habilitada: falta publicar la Factory v3 y el dominio.', 'error');
  try {
    const r = await crearPasskey('Clubber', C.RP_ID);
    const p = { credentialId: r.credentialId, qx: r.qx.toString(), qy: r.qy.toString() };
    p.address = await direccion(p); store.set('mocoa.cuenta', p); ACC = p; aviso('Cuenta creada en este dispositivo.', 'ok'); await pintar();
  } catch (e) { aviso(errorPasskey(e), 'error'); if (llaveLocalSoportada()) { $('llave-local').hidden = false; $('ll-clave').focus(); } }
}
// Cuenta con cédula y clave: la llave se deriva de las dos, así que es la misma en cualquier navegador (crear y entrar es lo mismo).
async function entrarClave() {
  try {
    const r = await entrarConClave($('ll-clave').value, $('ll-cedula').value);
    const p = { credentialId: r.credentialId, qx: r.qx.toString(), qy: r.qy.toString(), local: true }; p.address = await direccion(p);
    let existe = false; try { existe = (await rpc('eth_getCode', [p.address, 'latest'])) !== '0x' || Number(await rd(C.KYC || '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', 'kyc', 'getLevel', [p.address])) > 0; } catch { /* sin lectura */ }
    if (!existe && !(await invitacionValida())) return;
    if (!(await dialogoSi(`Tu cuenta es:\n${p.address}\n\n` + (existe ? 'Ya existe en la red.' : 'Es nueva. Si ya tenías una cuenta con otra dirección, cancela y revisa tu cédula y tu clave: con otros datos sale otra cuenta.') + '\n\n¿Continuar?'))) return;
    store.set('mocoa.cuenta', p); ACC = p; $('ll-clave').value = ''; aviso('Listo, estás en tu cuenta.', 'ok'); await pintar();
  } catch (e) { aviso(e.message || String(e), 'error'); }
}
// Entrar con una passkey que ya existe (en este teléfono o en tu cuenta de Google).
async function entrarPasskey() {
  try {
    const r = await entrarConPasskey(C.RP_ID);
    const p = { credentialId: r.credentialId, qx: r.qx.toString(), qy: r.qy.toString() }; p.address = await direccion(p);
    store.set('mocoa.cuenta', p); ACC = p; aviso('Listo, estás en tu cuenta.', 'ok'); await pintar();
  } catch (e) { aviso(e && e.name === 'NotAllowedError' ? 'No se encontró ninguna passkey de Club Jaguar o no la autorizaste. Si no tienes una, crea tu cuenta.' : (e.message || String(e)), 'error'); }
}
// Firma según el tipo de cuenta; si la llave local está bloqueada pide la clave una vez por sesión.
async function firmarCuenta(A, hash) {
  if (!A.local) return firmar(ethers.AbiCoder, A.credentialId, hash, C.RP_ID);
  if (!llaveLocalAbierta(A.credentialId)) {
    const c = await pedir('Escribe la clave de tu cuenta para firmar:', '', 'password'); if (!c) throw new Error('Operación cancelada');
    await desbloquearLlaveLocal(A.credentialId, c);
  }
  return firmarLocal(ethers.AbiCoder, A.credentialId, hash, C.RP_ID, location.origin);
}

// ── UserOp v0.7 ──
const hex16 = (n) => ethers.toBeHex(n, 16).slice(2);
async function enviar(calls, A = ACC) {
  if (!A) throw new Error('Primero crea tu cuenta');
  if (!C.RELAY) throw new Error('Falta configurar el relé');
  const code = await rpc('eth_getCode', [A.address, 'latest']);
  const nuevo = code === '0x';
  // Recuperación social: se activa sola en cada cuenta (alta en la primera operación; aplicada cuando vence el retardo).
  if (C.RECOVERY && C.NETWORK) {
    const q = iface.acc.encodeFunctionData('queueRecoveryModule', [C.RECOVERY]), ap = iface.acc.encodeFunctionData('applyRecoveryModule');
    if (nuevo) calls = [{ to: A.address, data: q }, ...calls];
    else {
      const m = await rd(A.address, 'acc', 'recoveryModule').catch(() => null);
      if (m && m === ethers.ZeroAddress) {
        const puede = await rpc('eth_call', [{ from: A.address, to: A.address, data: ap }, 'latest']).then(() => true, () => false);
        if (puede) calls = [{ to: A.address, data: ap }, ...calls];
      }
    }
  }
  // El gas se paga en JAG y el paymaster solo cobra lo que la cuenta le aprobó. Se aprueba una sola vez, dentro de la
  // primera operación (cubierta por la reserva porque la cuenta aún no tiene JAG), y así nunca queda bloqueada.
  const aprobado = await rd(C.JAG, 'jag', 'allowance', [A.address, C.PAYMASTER]).catch(() => null);
  if (aprobado !== null && aprobado < ethers.MaxUint256 / 2n) calls = [{ to: C.JAG, data: iface.jag.encodeFunctionData('approve', [C.PAYMASTER, ethers.MaxUint256]) }, ...calls];
  const nonce = await rd(C.ENTRYPOINT, 'ep', 'getNonce', [A.address, 0]);
  const callData = calls.length === 1
    ? iface.acc.encodeFunctionData('execute', [calls[0].to, 0, calls[0].data])
    : iface.acc.encodeFunctionData('executeBatch', [calls.map((c) => c.to), calls.map(() => 0), calls.map((c) => c.data)]);
  const prio0 = BigInt(await rpc('eth_maxPriorityFeePerGas', []).catch(() => '0x0'));
  let prio = prio0 > 30_000_000_000n ? prio0 : 30_000_000_000n;
  let maxFee = (BigInt(await rpc('eth_gasPrice', [])) * 125n) / 100n + prio; // margen de 25 %: el depósito del paymaster debe cubrir gas × maxFee antes de ejecutar
  const initCode = nuevo ? C.FACTORY + iface.fac.encodeFunctionData('createAccount', [pubBytes(BigInt(A.qx), BigInt(A.qy)), saltDe(A.credentialId)]).slice(2) : '0x';
  let g = { call: 500000n, ver: nuevo ? 3000000n : 1200000n, pre: 150000n, pmVer: 600000n, pmPost: 200000n };
  const pmAndData = () => C.PAYMASTER + hex16(g.pmVer) + hex16(g.pmPost) + C.PAYMASTER_DATA.slice(2);
  const armar = (signature) => ({ sender: A.address, nonce: ethers.toBeHex(nonce), callData,
    callGasLimit: ethers.toBeHex(g.call), verificationGasLimit: ethers.toBeHex(g.ver), preVerificationGas: ethers.toBeHex(g.pre),
    maxFeePerGas: ethers.toBeHex(maxFee), maxPriorityFeePerGas: ethers.toBeHex(prio),
    paymaster: C.PAYMASTER, paymasterVerificationGasLimit: ethers.toBeHex(g.pmVer), paymasterPostOpGasLimit: ethers.toBeHex(g.pmPost), paymasterData: C.PAYMASTER_DATA, signature,
    ...(nuevo ? { factory: initCode.slice(0, 42), factoryData: '0x' + initCode.slice(42) } : {}) });
  const call = async (method, params) => { const r = await (await fetch(C.RELAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json(); if (r.error) throw new Error(r.error.message); return r.result; };
  // El bundler exige un mínimo de maxFeePerGas: se lo pedimos a él en vez de calcularlo.
  try { const pr = await call('pimlico_getUserOperationGasPrice', []); const f = pr.standard || pr.fast; if (f) { maxFee = BigInt(f.maxFeePerGas); prio = BigInt(f.maxPriorityFeePerGas); } } catch { /* sin ese método: se queda el cálculo local */ }
  // Se mide el gas en vez de fijarlo (crear la cuenta cuesta mucho más que operar con ella). Con firma vacía el contrato sale antes de
  // verificar la passkey y el bundler subestima el gas de verificación (medido: 61.585 estimado frente a ~82.000 reales → AA26).
  // Por eso se estima con una firma de forma completa (flags y challenge correctos, r y s inventados): recorre todo el camino de
  // verificación y termina en "firma inválida", sin revertir, con el costo real.
  const empaquetar = () => [A.address, nonce, initCode, callData, '0x' + hex16(g.ver) + hex16(g.call), g.pre, '0x' + hex16(prio) + hex16(maxFee), pmAndData(), '0x'];
  try {
    const hEst = await rd(C.ENTRYPOINT, 'ep', 'getUserOpHash', [empaquetar()]);
    const authData = ethers.getBytes(ethers.concat([ethers.sha256(ethers.toUtf8Bytes(C.RP_ID)), '0x05', '0x00000000']));
    const cdj = `{"type":"webauthn.get","challenge":"${_util.b64u(ethers.getBytes(hEst))}","origin":"https://${C.RP_ID}","crossOrigin":false}`;
    const firmaDePrueba = encodeAssertion(ethers.AbiCoder, { authData, cdj, r: 2n ** 200n + 12345n, s: 2n ** 200n + 67890n });
    const e = await call('eth_estimateUserOperationGas', [armar(firmaDePrueba), C.ENTRYPOINT]);
    const m = (v, d) => (v ? (BigInt(v) * 12n) / 10n : d);
    g = { call: m(e.callGasLimit, g.call), ver: m(e.verificationGasLimit, g.ver), pre: m(e.preVerificationGas, g.pre),
      pmVer: m(e.paymasterVerificationGasLimit, g.pmVer), pmPost: m(e.paymasterPostOpGasLimit, g.pmPost) };
  } catch (err) { if (/AA\d\d|revert/i.test(String(err.message))) throw err; /* bundler sin estimación: se usan los límites fijos */ }
  const reserva = (g.call + g.ver + g.pre + g.pmVer + g.pmPost) * maxFee;
  const dep = BigInt(await rpc('eth_call', [{ to: C.ENTRYPOINT, data: ethers.id('balanceOf(address)').slice(0, 10) + ethers.zeroPadValue(C.PAYMASTER, 32).slice(2) }, 'latest']));
  if (dep < reserva) throw new Error(`El depósito del paymaster no alcanza: tiene ${ethers.formatEther(dep)} POL y esta operación reserva ${ethers.formatEther(reserva)} POL.`);
  const packed = empaquetar();
  const hash = await rd(C.ENTRYPOINT, 'ep', 'getUserOpHash', [packed]);
  const op = armar(await firmarCuenta(A, hash));
  const h = await call('eth_sendUserOperation', [op, C.ENTRYPOINT]);
  for (let i = 0; i < 36; i++) { await new Promise((r) => setTimeout(r, 5000)); // ≤12 consultas/min: el bundler público limita a 20/min por IP
    const rc = await call('eth_getUserOperationReceipt', [h]); if (rc) { if (!rc.success) throw new Error('La operación fue rechazada por la red'); return rc; } }
  throw new Error('La red tardó demasiado; revisa en unos minutos');
}
let ocupado = false; // una sola operación a la vez: un doble toque no publica ni paga dos veces
const accion = (txt, fn) => async () => { if (ocupado) { aviso('Espera: hay una operación en curso.'); return; } ocupado = true; try { aviso(txt + '…'); await fn(); aviso('Listo.', 'ok'); await pintar(); } catch (e) { aviso(String(e.shortMessage || e.message || e), 'error'); } finally { ocupado = false; } };

// ── Acciones ──
const pedirVerificacion = () => {
  const m = encodeURIComponent(`Hola, quiero verificar mi cuenta del Club Jaguar.\nMi dirección: ${ACC.address}`);
  window.open(`https://wa.me/${C.WHATSAPP}?text=${m}`, '_blank');
};
// Referidor: gana el PRIMER enlace que la persona abre (se guarda en este dispositivo); ?ref= solo cuenta si aún no hay uno guardado
{ const nuevo = new URLSearchParams(location.search).get('ref'); if (ethers.isAddress(nuevo || '') && !store.get('mocoa.ref')) store.set('mocoa.ref', nuevo); }
// El referidor se registra al crear o entrar a la cuenta (no al reclamar): el servicio de avisos guarda "cuenta → referidor", el primero que llega manda.
function mostrarInvitacion() {
  const sin = !refInvitacion(), b = $('b-crear'); if (b) b.hidden = sin; // sin enlace de invitación no se ofrece crear cuenta nueva
  const m = $('sin-invitacion'); if (m) m.hidden = !sin;
}
async function registrarReferidor() {
  if (!ACC || !C.AVISOS_URL) return;
  const marca = 'mocoa.refok.' + ACC.address; if (store.get(marca)) return;
  const ref = store.get('mocoa.ref') || new URLSearchParams(location.search).get('ref');
  const r = ethers.isAddress(ref || '') && ref.toLowerCase() !== ACC.address.toLowerCase() ? ref : C.REF_DEFECTO;
  if (!r || r.toLowerCase() === ACC.address.toLowerCase()) return;
  try { const x = await fetch(C.AVISOS_URL + '/ref', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cuenta: ACC.address, ref: r }) }); if (x.ok) store.set(marca, 1); } catch { /* se reintenta en la próxima carga */ }
}
const reclamar = accion('Reclamando tu bienvenida', async () => {
  const ref = store.get('mocoa.ref') || new URLSearchParams(location.search).get('ref');
  const propio = ACC && ref && ref.toLowerCase() === ACC.address.toLowerCase(); // nadie se refiere a sí mismo
  const r = ethers.isAddress(ref || '') && !propio ? ref : C.REF_DEFECTO;
  await enviar([{ to: C.WELCOME, data: iface.wm.encodeFunctionData('welcome', [r]) }]);
});
const publicar = accion('Publicando', async () => {
  const t = $('p-tipo').value.split(',').map(Number); // [categoría, condición]
  const pesos = Math.round(Number($('p-cop').value || 0));
  const centavos = BigInt(pesos) * 100n; // el anuncio queda en pesos; los JAG se calculan al comprar
  const meta = { titulo: $('p-titulo').value.trim(), descripcion: $('p-desc').value.trim() };
  const defectos = $('p-defectos').value.trim(); if (defectos) meta.defectos = defectos;
  const ubic = $('p-ubicacion').value.trim(); if (ubic) meta.ubicacion = ubic;
  const wa = $('p-whatsapp').value.trim(); if (wa) { if (!normalizaWA(wa)) throw new Error('Escribe tu WhatsApp con 10 dígitos, por ejemplo 3001234567'); meta.whatsapp = normalizaWA(wa); }
  if (t[2] === 1) meta.digital = true; // etiqueta informativa: el contrato lo trata como Servicio
  if (!meta.titulo || centavos <= 0n) throw new Error('Pon un título y un precio en pesos');
  const cantidad = Math.round(Number($('p-cantidad').value || 1));
  if (!(cantidad >= 1 && cantidad <= 10000)) throw new Error('La cantidad debe estar entre 1 y 10.000');
  const uri = 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(meta))));
  const calls = [{ to: C.MARKET, data: iface.mk.encodeFunctionData('createListing', [centavos, 1, t[0], t[1], Number($('p-garantia').value || 0), false, cantidad, uri]) }];
  // Primera publicación: el premio se reclama en la misma operación (el anuncio nuevo queda con el id = listingCount actual).
  if (pesos >= Number(C.REWARD_MIN_COP || 0) && (await premioDisponible())) {
    const id = await rd(C.MARKET, 'mk', 'listingCount');
    calls.push({ to: C.REWARD, data: iface.rw.encodeFunctionData('claim', [id]) });
  }
  await enviar(calls);
});
// Qué implica el tipo elegido (las reglas las aplica el contrato; aquí solo se informa)
function pintarNota() {
  const cat = Number($('p-tipo').value.split(',')[0]);
  $('p-nota').textContent = ([5, 6].includes(cat) ? 'Retracto (Art. 47): el comprador puede retractarse mientras no marques el servicio como entregado; una vez prestado no hay retracto. ' : cat === 0 ? 'Admite retracto: el comprador tiene 8 días tras recibirlo para retractarse (Art. 47, Ley 1480). ' : 'No admite retracto. ') + 'La garantía legal mínima según la condición la aplica el contrato; abajo puedes sumar días extra.';
}
// ── Plantillas de publicación (se guardan en este dispositivo, sin gas) ──
const plantillas = () => store.get('mocoa.plantillas') || [];
function pintarPlantillas() {
  const sel = $('p-plantilla'); if (!sel) return;
  sel.textContent = ''; const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Usar una plantilla…'; sel.append(o0);
  plantillas().forEach((x, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = x.titulo; sel.append(o); });
  $('b-plantilla-borrar').hidden = true;
}
function aplicarPlantilla() {
  const i = $('p-plantilla').value; $('b-plantilla-borrar').hidden = i === '';
  if (i === '') return; const x = plantillas()[Number(i)]; if (!x) return;
  $('p-titulo').value = x.titulo; $('p-desc').value = x.descripcion; $('p-cop').value = x.cop; $('p-tipo').value = x.tipo;
  $('p-garantia').value = x.garantia; $('p-cantidad').value = x.cantidad; $('p-defectos').value = x.defectos || ''; $('p-ubicacion').value = x.ubicacion || ''; pintarNota(); deCopAJag();
}
function guardarPlantilla() {
  const x = { titulo: $('p-titulo').value.trim(), descripcion: $('p-desc').value.trim(), cop: $('p-cop').value, tipo: $('p-tipo').value, garantia: $('p-garantia').value, cantidad: $('p-cantidad').value, defectos: $('p-defectos').value, ubicacion: $('p-ubicacion').value };
  if (!x.titulo) { aviso('Pon un título para guardar la plantilla.', 'error'); return; }
  const l = plantillas().filter((y) => y.titulo !== x.titulo); l.unshift(x); store.set('mocoa.plantillas', l.slice(0, 30));
  pintarPlantillas(); $('p-plantilla').value = '0'; $('b-plantilla-borrar').hidden = false; aviso('Plantilla guardada en este dispositivo.', 'ok');
}
function borrarPlantilla() {
  const i = Number($('p-plantilla').value); const l = plantillas(); if (!l[i]) return;
  l.splice(i, 1); store.set('mocoa.plantillas', l); pintarPlantillas(); aviso('Plantilla borrada.', 'ok');
}
// Devuelve los JAG del premio por primera publicación si esta cuenta aún puede reclamarlo y la Reserve tiene presupuesto; si no, null.
async function premioDisponible() {
  if (!C.REWARD || !ACC) return null;
  try {
    const [puede, q, alw, bal] = await Promise.all([rd(C.REWARD, 'rw', 'puedeReclamar', [ACC.address]), rd(C.REWARD, 'rw', 'quote'), rd(C.JAG, 'jag', 'allowance', [C.RESERVA, C.REWARD]), rd(C.JAG, 'jag', 'balanceOf', [C.RESERVA])]);
    return puede && alw >= q && bal >= q ? q : null; // hay premio mientras la Reserve tenga con qué pagarlo
  } catch { return null; }
}
const enviarJag = async () => {
  const para = $('e-para').value.trim(), txt = $('e-monto').value.trim().replace(',', '.');
  if (!ethers.isAddress(para)) { aviso('La dirección de destino no es válida.', 'error'); return; }
  if (para.toLowerCase() === ACC.address.toLowerCase()) { aviso('No puedes enviarte JAG a ti mismo.', 'error'); return; }
  let monto; try { monto = ethers.parseUnits(txt, 18); } catch { aviso('Escribe una cantidad válida de JAG.', 'error'); return; }
  if (monto <= 0n) { aviso('La cantidad debe ser mayor que cero.', 'error'); return; }
  const saldo = await rd(C.JAG, 'jag', 'balanceOf', [ACC.address]);
  if (monto > saldo) { aviso(`Solo tienes ${fmt(saldo)} JAG.`, 'error'); return; }
  if (!await dialogoSi(`Vas a enviar ${fmt(monto)} JAG a ${para}.\n\nEs una transferencia directa: no tiene garantía ni retracto y no se puede deshacer. Si es una compra, usa el Mercado.\n\n¿Confirmas?`)) return;
  await accion('Enviando tus JAG', async () => { await enviar([{ to: C.JAG, data: iface.jag.encodeFunctionData('transfer', [para, monto]) }]); $('e-monto').value = ''; })();
};

// ── Mi red y fondos ──
let errorRed = '';
async function contarReferidos() {
  // Los servidores públicos limitan getLogs a 50 bloques, así que el conteo lo hace el servicio de avisos (Cloudflare) con un RPC sin ese límite.
  if (!C.AVISOS_URL) { errorRed = 'servicio de lectura aún no activado'; return null; }
  for (let i = 0; i < 4; i++) {
    const r = await fetch(C.AVISOS_URL + '/referidos?address=' + ACC.address, { cache: 'no-store' }); if (!r.ok) { errorRed = 'servicio ' + r.status; return null; }
    const j = await r.json(); if (typeof j.n === 'number') { store.set('mocoa.red.' + ACC.address, { n: j.n, p: j.pendientes || 0 }); return j; }
    await new Promise((ok) => setTimeout(ok, 2500)); // primera vez: el servicio está calculando
  }
  errorRed = 'el servicio sigue calculando'; return null;
}
async function pintarFondos() {
  if (!ACC || !C.TREASURY) return;
  const bal = (a) => rd(C.JAG, 'jag', 'balanceOf', [a]).catch(() => null);
  const [t, s, r] = await Promise.all([bal(C.TREASURY), bal(C.SOCIAL_FUND), bal(C.RESERVA)]);
  const f = (v) => v === null ? '—' : fmt(v) + ' JAG' + (TASA ? ' (≈ ' + cop(Number(ethers.formatUnits(v, 18)) * TASA) + ' COP)' : '');
  const q = (m) => rd(C.SOCIAL_FUND, 'sf', m, []).catch(() => null);
  const [be, ba, bh, tr, td] = await Promise.all([q('balanceEmprendimientos'), q('balanceAmazonia'), q('balanceHabitantes'), q('totalReceived'), q('totalDistributed')]);
  let bolsas = '';
  if (be !== null && ba !== null && bh !== null) {
    const rep = be + ba + bh, sin = s !== null && s > rep ? s - rep : 0n;
    bolsas = `<br>&nbsp;&nbsp;· Emprendimientos: <b>${f(be)}</b><br>&nbsp;&nbsp;· Amazonía: <b>${f(ba)}</b><br>&nbsp;&nbsp;· Habitantes de calle: <b>${f(bh)}</b>` + (sin > 0n ? `<br>&nbsp;&nbsp;· Por repartir: <b>${f(sin)}</b>` : '') + (tr !== null ? `<br>&nbsp;&nbsp;<small>Recibido en total: ${fmt(tr)} JAG${td !== null ? ' · entregado a beneficiarios: ' + fmt(td) + ' JAG' : ''}</small>` : '');
  }
  $('red-fondos').innerHTML = `Tesoro: <b>${f(t)}</b><br>Fondo Social: <b>${f(s)}</b>${bolsas}<br>Reserva (premios y bienvenidas): <b>${f(r)}</b>`;
}
async function pintarRed() {
  if (!ACC || !C.REF_REGISTRO) return;
  const acc = await rd(C.REF_REGISTRO, 'rr', 'accrued', [ACC.address]).catch(() => null);
  const f = (v) => fmt(v) + ' JAG' + (TASA ? ' (≈ ' + cop(Number(ethers.formatUnits(v, 18)) * TASA) + ' COP)' : '');
  $('red-saldo').textContent = acc === null ? '' : 'Saldo de referidos por cobrar: ' + f(acc);
  const prev = store.get('mocoa.red.' + ACC.address); if (prev && prev.n !== undefined) $('red-ref').textContent = `Referidos directos: ${prev.n}` + (prev.p ? ` · ${prev.p} esperando verificación` : '');
  const n = await contarReferidos().catch(() => null);
  $('red-ref').textContent = n === null ? ((prev && prev.n !== undefined) ? `Referidos directos: ${prev.n} (no pude actualizar ahora)` : 'No pude contar tus referidos ahora (' + (errorRed || 'sin detalle') + '). Reintenta más tarde.') : `Referidos directos: ${n.n}` + (n.pendientes ? ` · ${n.pendientes} esperando verificación` : '');
}

// ── Novedades y avisos ──
async function pintarNovedades() {
  const el = $('novedades'); if (!ACC || !C.MARKET) { el.hidden = true; return; }
  const nl = Number(await rd(C.MARKET, 'mk', 'listingCount')), nr = C.BUSCO ? Number(await rd(C.MARKET, 'mk', 'requestCount')) : 0;
  const k = 'mocoa.vistos', v = store.get(k); if (!v) { store.set(k, { l: nl, r: nr }); el.hidden = true; return; } // primera visita: fija la base
  const dl = Math.max(0, nl - v.l), dr = Math.max(0, nr - v.r); if (!dl && !dr) { el.hidden = true; return; }
  const t = [dl ? `${dl} ${dl === 1 ? 'publicación nueva' : 'publicaciones nuevas'}` : '', dr ? `${dr} ${dr === 1 ? 'búsqueda nueva' : 'búsquedas nuevas'}` : ''].filter(Boolean).join(' y ');
  el.replaceChildren(document.createTextNode('🆕 ' + t + ' desde tu última visita. '), Object.assign(document.createElement('button'), { textContent: 'Entendido', onclick: () => { store.set(k, { l: nl, r: nr }); el.hidden = true; } }));
  el.hidden = false;
}
const avisosOK = () => !!(C.AVISOS_URL && C.VAPID_PUBLIC && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
async function pintarAvisos() {
  const c = $('avisos'); c.hidden = !(ACC && avisosOK()); if (c.hidden) return;
  const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription();
  $('b-avisos').textContent = sub ? '🔕 Dejar de recibir avisos' : '🔔 Avisarme de anuncios nuevos';
}
async function alternarAvisos() {
  try {
    let reg = await navigator.serviceWorker.getRegistration(); let sub = reg && await reg.pushManager.getSubscription();
    const post = (ruta, endpoint) => fetch(C.AVISOS_URL + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint }) }).then((r) => { if (!r.ok) throw new Error('El servicio de avisos respondió ' + r.status); });
    if (sub) { await post('/baja', sub.endpoint).catch(() => {}); await sub.unsubscribe(); aviso('Listo: no recibirás más avisos.', 'ok'); }
    else {
      if ((await Notification.requestPermission()) !== 'granted') return aviso('Las notificaciones están bloqueadas. Actívalas para este sitio en los ajustes de tu navegador y vuelve a tocar el botón.', 'error');
      reg = await navigator.serviceWorker.register('./sw.js?u=' + encodeURIComponent(C.AVISOS_URL)); await navigator.serviceWorker.ready;
      const clave = Uint8Array.from(atob(C.VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
      try { await post('/suscribir', sub.endpoint); } catch (e) { await sub.unsubscribe(); throw e; }
      aviso('Listo: te avisaremos cuando haya anuncios nuevos.', 'ok');
    }
    await pintarAvisos();
  } catch (e) { aviso('No se pudo activar los avisos: ' + (e.message || e) + ' Abre la página en Chrome (no dentro de WhatsApp) e inténtalo de nuevo.', 'error'); }
}
async function pintarInvitacion() {
  if (!ACC || !C.REF_REGISTRO) return;
  $('i-enlace').value = location.origin + location.pathname + '?ref=' + ACC.address;
  let saldo = 0n; try { saldo = await rd(C.REF_REGISTRO, 'rr', 'accrued', [ACC.address]); } catch { /* sin lectura */ }
  $('i-saldo').textContent = saldo > 0n ? `Tu saldo de referidos: ${fmt(saldo)} JAG` : 'Aún no tienes saldo de referidos.';
  $('b-retirar-ref').hidden = saldo === 0n;
}
const retirarReferidos = accion('Retirando tu saldo de referidos', () => enviar([{ to: C.REF_REGISTRO, data: iface.rr.encodeFunctionData('withdraw', []) }]));
const copiarInvitacion = () => { try { navigator.clipboard.writeText($('i-enlace').value); aviso('Enlace copiado.', 'ok'); } catch { $('i-enlace').select(); } };
async function pintarPremio() {
  const el = $('premio'); if (!el) return;
  const q = await premioDisponible();
  el.textContent = q ? `Tu primera publicación te regala $${Number(C.REWARD_COP || 50000).toLocaleString('es-CO')} COP en JAG (≈ ${fmt(q)} JAG), con un anuncio de al menos $${Number(C.REWARD_MIN_COP || 0).toLocaleString('es-CO')} COP.` : '';
}
// Premio de Navidad: $200.000 COP en JAG, una vez por cédula, para quien verifique su cédula desde el despliegue del módulo hasta el 25-dic-2026 (el módulo lo confirma).
const NAVIDAD_FIN = 1798261200; // 26-dic-2026 00:00 hora de Bogotá
const reclamarNavidad = accion('Reclamando tu premio de Navidad', () => enviar([{ to: C.REWARD, data: iface.rw.encodeFunctionData('claimNavidad', []) }]));
async function pintarNavidad() {
  const an = $('navidad-anuncio'), tx = $('navidad'), bt = $('b-navidad'); an.hidden = true; tx.textContent = ''; bt.hidden = true;
  if (!C.NAVIDAD || !C.REWARD) return;
  const cop = Number(C.NAVIDAD_COP || 200000).toLocaleString('es-CO');
  if (Date.now() / 1000 < NAVIDAD_FIN) { an.hidden = false; an.textContent = `🎄 Hasta el 25 de diciembre: verifica tu cuenta y recibe $${cop} COP en JAG, además de tu JAG de bienvenida. Un premio por cédula, hasta agotar existencias.`; }
  if (!ACC) return;
  try {
    const puede = await rd(C.REWARD, 'rw', 'puedeReclamarNavidad', [ACC.address]); if (!puede) return;
    const [q, alw, bal] = await Promise.all([rd(C.REWARD, 'rw', 'quoteNavidad'), rd(C.JAG, 'jag', 'allowance', [C.RESERVA, C.REWARD]), rd(C.JAG, 'jag', 'balanceOf', [C.RESERVA])]);
    if (alw < q || bal < q) { tx.textContent = '🎄 Tu premio de Navidad ya no tiene presupuesto: se agotó.'; return; }
    tx.textContent = `🎄 Tienes un premio de Navidad: $${cop} COP en JAG (≈ ${fmt(q)} JAG).`; bt.hidden = false;
  } catch { /* sin lectura */ }
}
async function comprar(id) {
  const q = await rd(C.MARKET, 'mk', 'quote', [id]); // JAG que cuesta hoy, según el protocolo
  const maxPrecio = (q * 102n) / 100n; // tope del comprador: hasta 2 % más si el precio se mueve antes de confirmar
  const tope = maxPrecio + (maxPrecio * BigInt(C.FEE_ARB_BPS)) / 10000n + (maxPrecio * 6n) / 100n; // + arbitraje + cadena de referidos (máx. ~5 %)
  const manifestacion = C.RETRACTO_CID ? `ipfs://${C.RETRACTO_CID}` : null;
  if (!await dialogoSi(`Hoy cuesta ${fmt(q)} JAG (el precio está fijado en pesos). Pagarás como máximo ${fmt(tope)} JAG con arbitraje y referidos.` + (manifestacion ? '' : '\nAviso: el texto de retracto aún no está publicado.') + '\n¿Confirmas?')) return;
  await accion('Comprando', async () => enviar([
    { to: C.JAG, data: iface.jag.encodeFunctionData('approve', [C.MARKET, tope]) },
    { to: C.MARKET, data: iface.mk.encodeFunctionData('purchase', [id, C.FEE_ARB_BPS, C.ENTREGA_SEG, maxPrecio]) }]))();
}
const confirmar = (id) => accion('Confirmando recibido', () => enviar([{ to: C.MARKET, data: iface.mk.encodeFunctionData('confirmReceipt', [id]) }]))();
const reclamarItem = (id) => accion('Reclamando tu compra', () => enviar([{ to: C.MARKET, data: iface.mk.encodeFunctionData('claimItem', [id]) }]))();

// ── Recuperación social ──
const params = new URLSearchParams(location.search);
const guardarGuardianes = accion('Guardando tus guardianes', async () => {
  const gs = $('g-lista').value.split(/[\s,;]+/).filter(Boolean);
  if (!gs.length || !gs.every((x) => ethers.isAddress(x))) throw new Error('Revisa las direcciones de tus guardianes');
  await enviar([{ to: C.NETWORK, data: iface.reg.encodeFunctionData('setGuardians', [gs, Number($('g-umbral').value)]) }]);
});
const cancelarRecuperacion = accion('Cancelando la recuperación', () => enviar([{ to: C.RECOVERY, data: iface.rec.encodeFunctionData('cancel') }]));
const claveNueva = (r) => pubBytes(BigInt(r.qx), BigInt(r.qy));
const enlaceGuardianes = (r) => location.origin + location.pathname + '?aprobar=' + r.old + '&clave=' + claveNueva(r);
async function iniciarRecuperacion() {
  try {
    const old = $('r-cuenta').value.trim();
    if (!ethers.isAddress(old)) return aviso('Escribe la dirección de tu cuenta anterior', 'error');
    let p, local = false;
    try { p = await crearPasskey('Clubber', C.RP_ID); }
    catch (e) {
      if (!llaveLocalSoportada() || !await dialogoSi('No se pudo usar la huella o el PIN de este teléfono. ¿Quieres proteger tu cuenta recuperada con una clave escrita (mínimo 8 caracteres)?')) throw e;
      const c = await pedir('Escribe la clave nueva (mínimo 8 caracteres):', '', 'password'); if (!c) return; p = await crearLlaveLocal(c); local = true;
    }
    store.set('mocoa.recuperacion', { old, credentialId: p.credentialId, qx: p.qx.toString(), qy: p.qy.toString(), local });
    await pintar();
  } catch (e) { aviso('No se pudo iniciar: ' + (e.message || e), 'error'); }
}
async function pintarRecuperacion() {
  const r = store.get('mocoa.recuperacion'); $('rec-paso').hidden = !r; if (!r) return;
  $('r-enlace').value = enlaceGuardianes(r);
  try {
    const [st, g] = await Promise.all([rd(C.RECOVERY, 'rec', 'status', [r.old]), rd(C.NETWORK, 'reg', 'guardiansOf', [r.old])]);
    const c = await rd(C.RECOVERY, 'rec', 'cands', [r.old, ethers.keccak256(claveNueva(r))]).catch(() => null);
    const n = c ? Number(c.count) : 0, ready = Number(st.readyAt), listo = ready && st.keyHash === ethers.keccak256(claveNueva(r));
    $('r-estado').textContent = listo ? (Date.now() / 1000 >= ready ? 'Aprobada. Ya puedes completar la recuperación.' : 'Aprobada. Falta esperar hasta ' + new Date(ready * 1000).toLocaleString('es-CO') + ' (protección de 48 horas).')
      : `Aprobaciones: ${n} de ${g[1]}. Envía el enlace a tus guardianes.`;
    $('b-completar').hidden = !(listo && Date.now() / 1000 >= ready);
  } catch { $('r-estado').textContent = 'No se pudo leer el estado.'; }
}
const completarRecuperacion = accion('Completando la recuperación', async () => {
  const r = store.get('mocoa.recuperacion'); const nuevaClave = { credentialId: r.credentialId, qx: r.qx, qy: r.qy, ...(r.local ? { local: true } : {}) };
  const ayuda = { ...nuevaClave, address: await direccion(nuevaClave) }; // cuenta auxiliar con la passkey nueva: solo paga el gas del paso final
  await enviar([{ to: C.RECOVERY, data: iface.rec.encodeFunctionData('execute', [r.old]) }], ayuda);
  ACC = { ...nuevaClave, address: r.old }; store.set('mocoa.cuenta', ACC); store.set('mocoa.recuperacion', null);
});
const aprobarRecuperacion = accion('Aprobando', () => enviar([{ to: C.RECOVERY, data: iface.rec.encodeFunctionData('approve', [params.get('aprobar'), params.get('clave')]) }]));
async function pintarAlertas() {
  $('g-aprobar').hidden = !(ACC && ethers.isAddress(params.get('aprobar') || '') && /^0x[0-9a-fA-F]{128}$/.test(params.get('clave') || ''));
  if (!$('g-aprobar').hidden) $('g-quien').textContent = params.get('aprobar');
  $('alerta').hidden = true;
  if (ACC && C.RECOVERY) { try { const st = await rd(C.RECOVERY, 'rec', 'status', [ACC.address]); if (Number(st.readyAt) > 0) $('alerta').hidden = false; } catch { /* sin lectura */ } }
}

// ── Pantalla ──
const leerMeta = (u) => { try { return JSON.parse(decodeURIComponent(escape(atob(u.split(',')[1])))); } catch { return {}; } };

// ── Precio en pesos ↔ JAG (el vendedor decide; la pantalla solo ayuda a convertir) ──
let TASA = null; // pesos colombianos por 1 JAG, leída del PriceRegistry (getJAGPrice()[0] viene en centavos de peso: 14716 = $147,16)
async function cargarTasa() {
  try {
    const r = await rd(C.PRICE_REGISTRY, 'pr', 'getJAGPrice');
    const t = Number(r[0]) / 100;
    if (t >= 1 && t <= 100000) TASA = t; // si el número no tiene sentido, no se usa
  } catch { /* sin tasa: el formulario sigue funcionando en JAG */ }
  actualizarEquivalencia(); deCopAJag(); pintarSaldo();
  if (TASA) mercado().catch(() => {});
}
const cop = (n) => '$' + Math.round(n).toLocaleString('es-CO');
function actualizarEquivalencia() {
  const eq = $('p-eq'); if (!eq) return;
  eq.textContent = TASA ? `1 JAG ≈ ${cop(TASA)} COP (precio del protocolo en este momento)` : '';
}
function deCopAJag() { const v = Number($('p-cop').value); $('p-precio').textContent = TASA && v > 0 ? `Equivale hoy a ${(v / TASA).toLocaleString('es-CO', { maximumFractionDigits: 2 })} JAG. Se recalcula al comprar.` : ''; }
let SALDO = null; // saldo de JAG de la cuenta (wei)
function pintarSaldo() {
  if (SALDO === null) return;
  $('saldo').textContent = fmt(SALDO) + ' JAG';
  $('saldo-cop').textContent = TASA ? '≈ ' + cop(Number(ethers.formatUnits(SALDO, 18)) * TASA) + ' COP' : '';
}
const tarjeta = (titulo, texto) => { const d = document.createElement('div'); d.className = 'card'; const h = document.createElement('b'); h.textContent = titulo; const p = document.createElement('p'); p.textContent = texto; d.append(h, p); return d; };
const boton = (d, t, f) => { const x = document.createElement('button'); x.textContent = t; x.onclick = f; d.append(x); };
// Contacto por WhatsApp: el número es opcional, lo escribe quien publica y queda visible en el anuncio (es público en la cadena).
const normalizaWA = (v) => { const d = String(v || '').replace(/\D/g, ''); if (/^3\d{9}$/.test(d)) return '57' + d; if (/^573\d{9}$/.test(d)) return d; return /^\d{10,15}$/.test(d) ? d : null; };
const botonWA = (d, m, texto, rotulo) => { const n = normalizaWA(m && m.whatsapp); if (!n) return; boton(d, rotulo, () => window.open(`https://wa.me/${n}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')); };
const uriDe = (m) => 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(m))));

// ── "Busco X": anuncios de compra con el pago bloqueado en garantía (Marketplace v8) ──
const publicarBusqueda = async () => {
  const t = $('b-tipo').value.split(',').map(Number); // [categoría, condición, (1 = servicio digital)]
  const pesos = Math.round(Number($('b-cop').value || 0)), centavos = BigInt(pesos) * 100n;
  const meta = { titulo: $('b-titulo').value.trim(), descripcion: $('b-desc').value.trim() };
  const ubic = $('b-ubicacion').value.trim(); if (ubic) meta.ubicacion = ubic;
  const wa = $('b-whatsapp').value.trim(); if (wa) { if (!normalizaWA(wa)) { aviso('Escribe tu WhatsApp con 10 dígitos, por ejemplo 3001234567.', 'error'); return; } meta.whatsapp = normalizaWA(wa); }
  if (t[2] === 1) meta.digital = true;
  if (!meta.titulo || centavos <= 0n) { aviso('Pon qué buscas y cuánto pagas en pesos.', 'error'); return; }
  let dep; try { dep = await rd(C.MARKET, 'mk', 'quoteRequest', [ACC.address, centavos, C.FEE_ARB_BPS]); } catch { aviso('No se pudo calcular el depósito ahora; intenta de nuevo.', 'error'); return; }
  const saldo = await rd(C.JAG, 'jag', 'balanceOf', [ACC.address]);
  if (saldo < dep) { aviso(`Para publicar esta búsqueda necesitas ${fmt(dep)} JAG disponibles y tienes ${fmt(saldo)}.`, 'error'); return; }
  const dias = Number($('b-dias').value);
  if (!await dialogoSi(`Vas a dejar en garantía hasta ${fmt(dep)} JAG (el pago de ${cop(pesos)} COP, el arbitraje, los referidos y un margen por si el JAG baja).\n\nCuando alguien acepte, se cobra solo lo necesario y el resto vuelve a ti. Si nadie acepta, o cancelas, recuperas todo. Vigencia: ${dias} día(s).\n\n¿Confirmas?`)) return;
  const n = [centavos, 1, t[0], t[1], Number($('b-garantia').value || 0), C.FEE_ARB_BPS, C.ENTREGA_SEG, dias * 86400, uriDe(meta)];
  await accion('Publicando tu búsqueda', async () => { await enviar([
    { to: C.JAG, data: iface.jag.encodeFunctionData('approve', [C.MARKET, (dep * 105n) / 100n]) },
    { to: C.MARKET, data: iface.mk.encodeFunctionData('createRequest', [n]) }]); $('b-titulo').value = ''; $('b-desc').value = ''; $('b-cop').value = ''; })();
};
const aceptarBusqueda = async (id, titulo, pesos) => {
  if (!await dialogoSi(`Aceptas entregar «${titulo}» por ${cop(pesos)} COP a quien lo busca.\n\nEl pago ya está en garantía: se libera cuando el comprador confirme la recepción, con las mismas reglas de retracto y garantía de cualquier venta.\n\n¿Confirmas?`)) return;
  return accion('Aceptando la búsqueda', () => enviar([{ to: C.MARKET, data: iface.mk.encodeFunctionData('acceptRequest', [id]) }]))();
};
const cancelarBusqueda = (id) => accion('Cancelando tu búsqueda', () => enviar([{ to: C.MARKET, data: iface.mk.encodeFunctionData('cancelRequest', [id]) }]))();
let marcaBusco = 0;
async function busquedas() {
  const sec = $('se-busca'); sec.hidden = !C.BUSCO; if (!C.BUSCO) return;
  const destino = $('lista-busco'), mi = ++marcaBusco, cont = document.createElement('div');
  const yo = ACC ? ACC.address.toLowerCase() : null;
  const n = Number(await rd(C.MARKET, 'mk', 'requestCount')), ahora = Date.now() / 1000; let hay = 0;
  for (let id = n - 1; id >= 0 && id >= n - 60; id--) {
    const r = await rd(C.MARKET, 'mk', 'getRequest', [id]);
    if (Number(r.status) !== 0) continue; // solo las abiertas
    const mio = !!yo && r.buyer.toLowerCase() === yo, vencida = Number(r.expiresAt) < ahora;
    if (vencida && !mio) continue;
    const m = leerMeta(r.metadataURI), pesos = Number(r.priceCOPCents) / 100;
    const jag = TASA ? ` ≈ ${(pesos / TASA).toLocaleString('es-CO', { maximumFractionDigits: 2 })} JAG hoy` : '';
    const d = tarjeta('🔎 Se busca: ' + (m.titulo || `Búsqueda ${id}`), (m.descripcion || '') + (m.digital ? ' · 💻 Servicio digital' : '') + (m.ubicacion ? ' · 📍 ' + m.ubicacion : '') + ` · Paga ${cop(pesos)} COP${jag} · ${vencida ? 'VENCIDA' : 'Vigente hasta ' + new Date(Number(r.expiresAt) * 1000).toLocaleDateString('es-CO')}` + (mio ? ' · TU BÚSQUEDA' : ''));
    if (mio) boton(d, vencida ? 'Recuperar mi depósito' : 'Cancelar y recuperar mi depósito', () => cancelarBusqueda(id));
    else if (ACC && !vencida) boton(d, 'Lo tengo: aceptar', () => aceptarBusqueda(id, m.titulo || `Búsqueda ${id}`, pesos));
    if (!mio && !vencida) botonWA(d, m, `Hola, vi tu búsqueda "${m.titulo || 'en Club Jaguar'}" en Club Jaguar y creo que puedo ayudarte.`, '💬 Escribir al comprador');
    cont.append(d); hay++;
  }
  if (!hay) cont.textContent = 'Nadie busca nada por ahora.';
  if (mi === marcaBusco) destino.replaceChildren(...cont.childNodes);
}
let marcaMercado = 0; // si dos lecturas se cruzan, solo pinta la última y siempre de una vez
async function mercado() {
  const destino = $('lista'), mi = ++marcaMercado; destino.textContent = 'Cargando…';
  const cont = document.createElement('div');
  const yo = ACC ? ACC.address.toLowerCase() : null, mismo = (a) => yo && String(a).toLowerCase() === yo;
  const [nl, np] = await Promise.all([rd(C.MARKET, 'mk', 'listingCount'), rd(C.MARKET, 'mk', 'purchaseCount')]).then((r) => r.map(Number));
  cont.textContent = ''; let hay = 0;
  // Mis compras y mis ventas (cada unidad comprada tiene su propio registro)
  if (ACC) for (let pid = np - 1; pid >= 0 && pid >= np - 40; pid--) {
    const b = await rd(C.MARKET, 'mk', 'purchases', [pid]); const lid = Number(b.listingId);
    const esComprador = mismo(b.buyer);
    const l = await rd(C.MARKET, 'mk', 'listings', [lid]); const m = leerMeta(l.metadataURI);
    if (esComprador) {
      const d = tarjeta(m.titulo || `Publicación ${lid}`, `Tu compra · ${cop(Number(l.priceCOPCents) / 100)} COP · pagaste ${fmt(b.priceJAG)} JAG`);
      boton(d, 'Ya lo recibí', () => confirmar(pid)); boton(d, 'Reclamar mi compra', () => reclamarItem(pid));
      botonWA(d, m, `Hola, te compré "${m.titulo || 'tu anuncio'}" en Club Jaguar y quiero coordinar la entrega.`, '💬 Escribir al vendedor');
      if ([5, 6].includes(Number(l.category)) && C.RETRACT) { // servicios: retracto solo mientras no se haya prestado (el vendedor no marcó entregado)
        let st = null, pre = false;
        try { st = Number((await rd(C.ESCROW, 'es', 'getCore', [b.escrowTxId])).status); pre = await rd(C.RETRACT, 'rt', 'preRetracted', [b.escrowTxId]); } catch { /* sin lectura */ }
        if (pre) {
          d.append(Object.assign(document.createElement('p'), { textContent: 'Retracto registrado. Tu reembolso llega cuando se confirme la compra.' }));
          if (st === 7) boton(d, 'Recibir mi reembolso', () => accion('Reembolsando', () => enviar([{ to: C.RETRACT, data: iface.rt.encodeFunctionData('settlePreRetract', [b.escrowTxId]) }]))());
        } else if (st === 0) {
          boton(d, 'Retractarme (servicio aún no prestado)', async () => {
            if (!await dialogoSi('Te retractas de este servicio antes de que el vendedor lo marque como prestado. La comisión del protocolo corresponde a un servicio de intermediación y no se devuelve. ¿Confirmas?')) return;
            const texto = C.RETRACTO_CID ? `ipfs://${C.RETRACTO_CID}` : C.RETRACTO_TEXTO;
            accion('Registrando tu retracto', () => enviar([{ to: C.RETRACT, data: iface.rt.encodeFunctionData('retractService', [b.escrowTxId, ethers.keccak256(ethers.toUtf8Bytes(texto))]) }]))();
          });
        }
      }
      if (C.BUSCO && C.REWARD) { // premio de compra: solo si la compra nació de un "busco" completado (el módulo lo confirma)
        let puedeC = false; try { puedeC = await rd(C.REWARD, 'rw', 'puedeReclamarCompra', [pid, ACC.address]); } catch { /* sin premio */ }
        if (puedeC) { d.append(Object.assign(document.createElement('p'), { textContent: `Tu búsqueda se completó. Tienes un premio de $${Number(C.REWARD_COP || 50000).toLocaleString('es-CO')} COP en JAG.` }));
          boton(d, 'Reclamar mi premio por mi compra', () => accion('Reclamando tu premio', () => enviar([{ to: C.REWARD, data: iface.rw.encodeFunctionData('claimBuy', [pid]) }]))()); }
      }
      cont.append(d); hay++;
    } else if (mismo(l.seller)) {
      // Mis ventas: marcar entregado (Active) y cobrar tras la ventana de retracto (Held)
      let st = null, tr = null;
      try { st = Number((await rd(C.ESCROW, 'es', 'getCore', [b.escrowTxId])).status); tr = await rd(C.RETRACT, 'rt', 'terms', [b.escrowTxId]); } catch { /* sin lectura */ }
      const nombre = m.titulo || `Publicación ${lid}`;
      if (st === 0) {
        const d = tarjeta(nombre, `Venta #${pid} · por entregar. Cuando entregues, márcalo para que el comprador pueda confirmar.`);
        boton(d, 'Marcar entregado', () => accion('Marcando entregado', () => enviar([{ to: C.ESCROW, data: iface.es.encodeFunctionData('markDelivered', [b.escrowTxId]) }]))());
        cont.append(d); hay++;
      } else if (st === 7 && tr && Number(tr.phase) === 1) {
        const hasta = new Date(Number(tr.retractDeadline) * 1000), vencido = Date.now() > hasta.getTime();
        const d = tarjeta(nombre, `Venta #${pid} · pago retenido por el derecho de retracto del comprador (hasta ${hasta.toLocaleDateString('es-CO')}).`);
        if (vencido) boton(d, 'Cobrar mi venta', () => accion('Cobrando tu venta', () => enviar([{ to: C.RETRACT, data: iface.rt.encodeFunctionData('claimAfterRetract', [b.escrowTxId]) }]))());
        cont.append(d); hay++;
      }
    }
    if (!esComprador && mismo(l.seller) && C.REWARD) {
      let puede = false; try { puede = await rd(C.REWARD, 'rw', 'puedeReclamarVenta', [pid, ACC.address]); } catch { /* sin premio */ }
      if (puede) { // primera venta ya cobrada: premio (solo si el módulo confirma que se puede pagar)
        const d = tarjeta(m.titulo || `Publicación ${lid}`, `Vendiste por primera vez. Tienes un premio de $${Number(C.REWARD_COP || 50000).toLocaleString('es-CO')} COP en JAG.`);
        boton(d, 'Reclamar mi premio por vender', () => accion('Reclamando tu premio', () => enviar([{ to: C.REWARD, data: iface.rw.encodeFunctionData('claimSale', [pid]) }]))()); cont.append(d); hay++;
      }
    }
  }
  // Anuncios: los activos con unidades para todos; los míos pausados, también para mí
  const guardar = (id, l, o, msg) => accion(msg, () => enviar([{ to: C.MARKET, data: iface.mk.encodeFunctionData('updateListing', [id, o.precio ?? l.priceCOPCents, o.stock ?? l.stock, o.uri ?? l.metadataURI, o.activo ?? l.active]) }]))();
  for (let id = nl - 1; id >= 0 && id >= nl - 60; id--) {
    const l = await rd(C.MARKET, 'mk', 'listings', [id]);
    const mio = mismo(l.seller), disponible = l.active && l.stock > 0n, pausado = !l.active && l.stock > 0n;
    if (!disponible && !(mio && pausado)) continue;
    const m = leerMeta(l.metadataURI);
    let precio = cop(Number(l.priceCOPCents) / 100) + ' COP';
    if (disponible) { try { precio += ` ≈ ${fmt(await rd(C.MARKET, 'mk', 'quote', [id]))} JAG hoy`; } catch { /* sin tasa válida */ } }
    const d = tarjeta(m.titulo || `Publicación ${id}`, (m.descripcion || '') + (m.digital ? ' · 💻 Servicio digital' : '') + (m.ubicacion ? ' · 📍 ' + m.ubicacion : '') + ' · ' + precio + (l.stock > 1n ? ` · Quedan ${l.stock}` : '') + (pausado ? ' · PAUSADO' : ''));
    if (ACC) {
      if (mio) {
        boton(d, 'Editar', async () => {
          const p = await pedir('Precio en pesos (COP):', String(Number(l.priceCOPCents) / 100)); if (p === null) return;
          const q = await pedir('Cantidad disponible:', String(l.stock)); if (q === null) return;
          const desc = await pedir('Descripción:', m.descripcion || ''); if (desc === null) return;
          const pesos = Math.round(Number(p)), cant = Math.round(Number(q));
          if (!(pesos > 0) || !(cant >= 0 && cant <= 10000)) { aviso('Precio o cantidad no válidos.', 'error'); return; }
          guardar(id, l, { precio: BigInt(pesos) * 100n, stock: BigInt(cant), uri: uriDe({ ...m, descripcion: desc.trim() }), activo: cant > 0 && l.active }, 'Guardando los cambios');
        });
        boton(d, pausado ? 'Reanudar' : 'Pausar', () => guardar(id, l, { activo: pausado }, pausado ? 'Reanudando tu anuncio' : 'Pausando tu anuncio'));
        boton(d, 'Eliminar mi anuncio', async () => { if (await dialogoSi('¿Eliminar este anuncio? Dejará de verse en el Mercado.' + (l.stock > 1n ? ` Se cierran las ${l.stock} unidades que quedan; las ya compradas siguen su curso.` : ''))) guardar(id, l, { stock: 0n, activo: false }, 'Eliminando tu anuncio'); });
      } else boton(d, 'Comprar', () => comprar(id));
    }
    if (!mio) botonWA(d, m, `Hola, vi tu anuncio "${m.titulo || 'en Club Jaguar'}" en Club Jaguar y quiero preguntarte algo.`, '💬 Escribir al vendedor');
    cont.append(d); hay++;
  }
  if (!hay) cont.textContent = 'Aún no hay publicaciones.';
  if (mi === marcaMercado) destino.replaceChildren(...cont.childNodes);
}
async function pintar() {
  $('sin-cuenta').hidden = !!ACC; $('con-cuenta').hidden = !ACC;
  mostrarInvitacion(); registrarReferidor().catch(() => {}); pintarPremio().catch(() => {}); pintarInvitacion().catch(() => {}); pintarRed().catch(() => {}); pintarFondos().catch(() => {}); pintarNovedades().catch(() => {}); pintarAvisos().catch(() => {}); pintarNavidad().catch(() => {});
  if (!ACC) { if (C.RECOVERY && C.NETWORK) await pintarRecuperacion(); return; }
  await pintarAlertas();
  $('dir').textContent = ACC.address;
  try {
    const [bal, nivel, ya] = await Promise.all([rd(C.JAG, 'jag', 'balanceOf', [ACC.address]), rd(C.KYC || '0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8', 'kyc', 'getLevel', [ACC.address]), rd(C.WELCOME, 'wm', 'claimed', [ACC.address])]);
    SALDO = bal; pintarSaldo();
    $('paso').textContent = ya ? '' : Number(nivel) < 1 ? 'Primero verifica tu identidad para recibir tu JAG de bienvenida.' : 'Ya puedes reclamar tu JAG de bienvenida.';
    $('b-verificar').hidden = ya || Number(nivel) >= 1; $('b-reclamar').hidden = ya || Number(nivel) < 1;
    $('vender').hidden = Number(nivel) < 1; $('buscar').hidden = !C.BUSCO || Number(nivel) < 1;
  } catch { $('saldo').textContent = '—'; }
  mercado().catch(() => { $('lista').textContent = 'No se pudo leer el mercado.'; });
  busquedas().catch(() => { $('lista-busco').textContent = 'No se pudieron leer las búsquedas.'; });
}
(async () => {
  C = await (await fetch('./config.json')).json(); ACC = store.get('mocoa.cuenta');
  $('b-avisos').onclick = alternarAvisos; $('b-crear').onclick = crearCuenta; $('b-crear-local').onclick = entrarClave; $('b-entrar-pk').onclick = entrarPasskey; $('b-recuperar').onclick = iniciarRecuperacion; $('b-completar').onclick = completarRecuperacion; $('b-guardianes').onclick = guardarGuardianes; $('b-aprobar').onclick = aprobarRecuperacion; $('b-cancelar').onclick = cancelarRecuperacion; $('b-copiar').onclick = () => { try { navigator.clipboard.writeText($('r-enlace').value); aviso('Enlace copiado.', 'ok'); } catch { $('r-enlace').select(); } }; $('b-verificar').onclick = pedirVerificacion; $('b-reclamar').onclick = reclamar; $('b-publicar').onclick = publicar; $('b-copiar-inv').onclick = copiarInvitacion; $('b-enviar').onclick = enviarJag; $('b-retirar-ref').onclick = retirarReferidos; $('p-plantilla').onchange = aplicarPlantilla; $('b-plantilla').onclick = guardarPlantilla; $('b-plantilla-borrar').onclick = borrarPlantilla; pintarPlantillas(); $('p-tipo').onchange = pintarNota; pintarNota();
  $('b-tipo').innerHTML = $('p-tipo').innerHTML; $('b-publicar-busco').onclick = publicarBusqueda; $('b-navidad').onclick = reclamarNavidad;
  $('retracto').textContent = C.RETRACTO_TEXTO;
  $('p-cop').oninput = deCopAJag; cargarTasa();
  await pintar();
})();
