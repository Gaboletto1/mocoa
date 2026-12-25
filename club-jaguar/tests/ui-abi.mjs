import fs from 'node:fs'; import solc from 'solc'; import { ethers } from 'ethers';
const app = fs.readFileSync('../ui/app.js','utf8');
const m = app.match(/const ABI = (\{[\s\S]*?\n\});\nconst iface/); const ABI = new Function('return ' + m[1])();
const comp = (f, extra={}) => { const o = JSON.parse(solc.compile(JSON.stringify({ language:'Solidity', sources:{ 'a.sol':{content:fs.readFileSync(f,'utf8')} }, settings:{ optimizer:{enabled:true,runs:1}, outputSelection:{'*':{'*':['abi']}} } }))); return o.contracts['a.sol']; };
const v8 = comp('../contracts/ClubberMarketplaceV8.sol').ClubberMarketplaceV8.abi, rw2 = comp('../contracts/FirstListingRewardV2.sol').FirstListingRewardV2.abi;
let bad = 0;
const check = (key, abi) => { const I = new ethers.Interface(abi); for (const frag of new ethers.Interface(ABI[key]).fragments) { if (frag.type !== 'function') continue; let g; try { g = I.getFunction(frag.name); } catch { console.log('FALTA en contrato:', key, frag.name); bad++; continue; }
  if (g.selector !== frag.selector) { console.log('SELECTOR DISTINTO', key, frag.name, frag.format('sighash'), g.format('sighash')); bad++; }
  else if (frag.format('full') !== g.format('full').replace(/ (external|public)/g,'').trim() && key==='mk' && frag.name==='getRequest') console.log('  (info) firma completa', frag.name); } };
// mercado: solo lo que existe en v8 (las lecturas de v7 también deben existir en v8)
check('mk', v8); check('rw', rw2);
// el struct devuelto por getRequest tiene los mismos nombres y orden
const I8 = new ethers.Interface(v8), IU = new ethers.Interface(ABI.mk);
const a = I8.getFunction('getRequest').outputs[0].components.map(c=>c.name+':'+c.type).join(','), b = IU.getFunction('getRequest').outputs[0].components.map(c=>c.name+':'+c.type).join(',');
if (a !== b) { console.log('STRUCT DISTINTO\n', a, '\n', b); bad++; }
const c1 = I8.getFunction('createRequest').inputs[0].components.map(c=>c.name+':'+c.type).join(','), c2 = IU.getFunction('createRequest').inputs[0].components.map(c=>c.name+':'+c.type).join(',');
if (c1 !== c2) { console.log('NewRequest DISTINTO\n', c1, '\n', c2); bad++; }
console.log(bad ? bad + ' problemas' : 'ABI de la interfaz = ABI de los contratos (v8 y premios V2)'); process.exit(bad?1:0);
