# Club Jaguar — interfaz mínima, passkey (WebAuthn) y recuperación social

Rama `club-jaguar-v3`. Sitio vivo (`main`) sin tocar.

Desplegado en Polygon Mainnet (23-dic-2026, por Gabriel con `scripts/activar.js`; direcciones tomadas de su salida, checksum válido, sin verificar en Polygonscan):
- AccountFactory v3 (WebAuthn): `0x5Acd2Cfe3Cc704c86251867693d1e6178d1232Df`
- SupportNetworkRegistry: `0x658FAfC60ccF4574CeBEdec3EaFF56432d54b1E0`
- RecoveryModule: `0x8c74C9cbe94623e994d4cDc2815119Baa4d0819E`

Configuración de fase 0 (decidida por Claude, reversible):
- `RELAY`: bundler público de Pimlico (`public.pimlico.io`), sin llave, 20 solicitudes/min por IP, apto para pruebas. Para producción: `relay/relay-worker.js` con llave propia y cambiar solo `RELAY`.
- `RP_ID`: `gaboletto1.github.io` (la interfaz queda en `/mocoa/club-jaguar/ui/`). Cambiar de dominio después = recuperación social: los guardianes aprueban la passkey nueva.
- `RETRACTO_CID`: CIDv1 calculado localmente de `ui/retracto.txt` (307 bytes). Aún NO está anclado (pin) en ninguna red IPFS.

| Carpeta | Contenido | Estado |
|---|---|---|
| `contracts/` | `WebAuthnLib` (verifica passkey con el precompile P-256), `RecoveryModule` (M-de-N, 48 h, cancelable), `SupportNetworkRegistry` | compilan; probados en EVM local |
| `scripts/activar.js` | parchea `SmartAccount.sol`, compila y despliega Registry, RecoveryModule y AccountFactory v3 (`--ejecutar`) | probado en simulación con stubs |
| `scripts/limpieza.js` | estado, `claimRetractHold`, barrido de wallets de prueba, prueba de bienvenida (simulación por defecto) | sintaxis validada; sin correr contra la cadena |
| `relay/relay-worker.js` | relé de bundler (llave de Pimlico como secreto, límites por cuenta) | rechazos probados; sin publicar |
| `ui/` | app sin servidor: cuenta con passkey, bienvenida, publicar, comprar, confirmar, recuperación | probada en Chromium con RPC simulado |
| `tests/` | `test2.mjs`: registro + módulo (10 escenarios). Requiere `npm i solc ethers @ethereumjs/evm @ethereumjs/common @ethereumjs/statemanager @ethereumjs/util` | pasa |

## Para completar
1. Anclar `ui/retracto.txt` en IPFS (el CID ya coincide).
2. Publicar (merge a `main`) para que GitHub Pages sirva la interfaz.

## Supuestos sin verificar contra la cadena
`PAYMASTER_DATA` = `0x`; `FEE_ARB_BPS` 300 y `ENTREGA_SEG` 7 días; getter `purchases(uint256)` con `buyer` primero; enum de categorías de Marketplace v5; `queueRecoveryModule`/`applyRecoveryModule` de SmartAccount según las notas del proyecto.
