// Mocoa — verifica a un Clubber en UN solo paso: KYC en ComplyKYC + cédula registrada en el módulo de premios.
//   CED=<cedula> node kycGrant.js <wallet> [nivel] [pol]   (pol: solo si quieres enviar POL a la wallet; por defecto no envía)
// El hash de la cédula lleva el secreto KYC_SECRET (nunca se publica la cédula ni se puede recalcular sin él) y es el
// mismo en ComplyKYC y en el módulo de premios. Es idempotente: repetirlo no duplica nada.
const { ethers } = require("ethers");
const fs = require("fs");
const env = {};
for (const l of fs.readFileSync(".env", "utf8").split("\n")) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim(); }
if (!env.KYC_SECRET) {
  const s = ethers.hexlify(ethers.randomBytes(32));
  fs.appendFileSync(".env", "KYC_SECRET=" + s + "\n");
  env.KYC_SECRET = s;
  console.log("Valor secreto de KYC creado en .env. GUARDALO APARTE: sin el no se recalcula ningun hash.\n");
}
const [wallet, nivel, pol] = process.argv.slice(2);
if (!ethers.isAddress(wallet)) { console.log("uso: CED=<cedula> node kycGrant.js <wallet> [nivel] [pol]"); process.exit(1); }
const cedula = (process.env.CED || "").trim();
if (!cedula) { console.log("sin cedula, no se otorga nada"); process.exit(1); }
if (!env.RPC_URL || !env.PRIVATE_KEY) { console.log("Faltan RPC_URL o PRIVATE_KEY en .env"); process.exit(1); }
const docHash = ethers.keccak256(ethers.toUtf8Bytes(cedula + ":" + env.KYC_SECRET));
const REWARD = (() => { try { return JSON.parse(fs.readFileSync("deployed-recompensa.json", "utf8")).FirstListingReward; } catch { return "0x0dFD5Feb8B8b183324de4b5f3eF09e88Fd4Ae739"; } })(); // módulo de premios vigente (lo escribe recompensa.js)

(async () => {
  const p = new ethers.JsonRpcProvider(env.RPC_URL, 137, { staticNetwork: true });
  const gp = ethers.parseUnits("300", "gwei");
  p.getFeeData = async () => ({ gasPrice: gp, maxFeePerGas: gp, maxPriorityFeePerGas: gp / 8n });
  const w = new ethers.Wallet(env.PRIVATE_KEY, p);
  const kyc = new ethers.Contract("0xaFC7b835e8AAC215F08866a546F8C054fFbA83C8",
    JSON.parse(fs.readFileSync("artifacts/contracts_ComplyKYC_sol_ComplyKYC.abi", "utf8")), w);
  const n = Number(nivel || 1);
  console.log("hash:", docHash.slice(0, 14) + "...");

  if (Number(await kyc.getLevel(wallet)) < n) {
    await (await kyc.grantLevel(wallet, n, docHash, 0, n === 1 ? "Basico" : "Nivel " + n, { gasLimit: 300000n })).wait();
    console.log("KYC nivel", n, "otorgado");
  } else console.log("ya tenia nivel", (await kyc.getLevel(wallet)).toString());

  const rw = new ethers.Contract(REWARD, ["function docOf(address) view returns (bytes32)", "function docUsed(bytes32) view returns (bool)", "function registrar(address,bytes32)"], w);
  if ((await rw.docOf(wallet)) === docHash) console.log("cedula ya registrada para los premios");
  else {
    const usada = await rw.docUsed(docHash);
    try { await (await rw.registrar(wallet, docHash, { gasLimit: 120000n })).wait(); console.log("cedula registrada para los premios" + (usada ? " (OJO: esa cedula ya cobro su premio de publicar)" : "")); }
    catch (e) { console.log("no se pudo registrar la cedula en los premios:", e.shortMessage || e.message); }
  }

  try { // premio de Navidad: elegible si la cédula se registró entre el 25-dic-2026 00:00 y el 26-dic 00:00 (hora de Bogotá)
    const nv = new ethers.Contract(REWARD, ["function docNavidadOk(bytes32) view returns (bool)", "function docNavidadUsed(bytes32) view returns (bool)"], p);
    console.log("premio de Navidad:", (await nv.docNavidadUsed(docHash)) ? "ya cobrado" : (await nv.docNavidadOk(docHash)) ? "ELEGIBLE (la persona lo reclama desde su cuenta)" : "no elegible (fuera de la ventana del 25 de diciembre)");
  } catch { /* módulo sin premio de Navidad */ }
  const envio = ethers.parseEther(pol || "0"); // las cuentas de Club Jaguar pagan el gas con JAG: solo se envía POL si lo pides
  if (envio > 0n && (await p.getBalance(wallet)) < envio) { await (await w.sendTransaction({ to: wallet, value: envio })).wait(); console.log("POL enviado"); }
  console.log("saldo POL:", ethers.formatEther(await p.getBalance(wallet)));
})().catch((e) => console.error(e.shortMessage || e.message));
