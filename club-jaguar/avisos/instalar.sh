#!/data/data/com.termux/files/usr/bin/bash
# Instala y despliega los avisos push de Club Jaguar. Uso: bash instalar.sh <SHA_COMMIT>
set -e
SHA="${1:?falta el SHA del commit}"; B="https://raw.githubusercontent.com/Gaboletto1/mocoa/$SHA/club-jaguar/avisos"
mkdir -p ~/mocoa-avisos && cd ~/mocoa-avisos
for f in worker.js wrangler.toml package.json; do curl -fsSO "$B/$f"; done
echo "avisos instalar v4"
npm install --ignore-scripts --no-audit --no-fund >/dev/null
# workerd (solo para pruebas locales) no existe para Android y wrangler lo carga al arrancar: se anula su binario; desplegar no lo usa.
sed -i 's|^var { binPath } = generateBinPath();|var binPath = "/sin-workerd";|' node_modules/workerd/lib/main.js
npx wrangler --version >/dev/null 2>&1 || { echo "wrangler no arranca:"; npx wrangler --version 2>&1 | head -8; exit 1; }
# Llaves VAPID: la privada nunca se imprime; va directo al secreto del Worker.
node -e "
const c=require('crypto');const {publicKey,privateKey}=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const j=privateKey.export({format:'jwk'});const pub=Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]).toString('base64url');
require('fs').writeFileSync('.vapid_pub',pub);require('fs').writeFileSync('.vapid_priv',j.d);"
PUB=$(cat .vapid_pub)
sed -i "s|__VAPID_PUBLIC__|$PUB|" wrangler.toml
OUT=$(npx wrangler kv namespace create SUBS 2>&1 || true); echo "$OUT" | tail -5
ID=$(echo "$OUT" | grep -oE '[0-9a-f]{32}' | head -1)
[ -n "$ID" ] || { echo "No pude leer el id del KV: pégame la salida de arriba"; exit 1; }
sed -i "s|__KV_ID__|$ID|" wrangler.toml
npx wrangler deploy 2>&1 | tail -6
npx wrangler secret put VAPID_PRIVATE < .vapid_priv
# La URL de Alchemy sale de tu .env y va directo al secreto; no se imprime.
grep "^RPC_URL=" ~/mocoa-deploy/.env | head -1 | cut -d= -f2- | tr -d '"\r' | npx wrangler secret put ALCHEMY_URL
shred -u .vapid_priv 2>/dev/null || rm -f .vapid_priv
echo; echo "LLAVE PÚBLICA (cópiala y pégamela en el chat): $PUB"
