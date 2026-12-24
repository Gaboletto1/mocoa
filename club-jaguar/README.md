# Club Jaguar — interfaz mínima, passkey (WebAuthn) y recuperación social

Rama `club-jaguar-v3`. Nada de esto está desplegado. Sitio vivo (`main`) sin tocar.

| Carpeta | Contenido | Estado |
|---|---|---|
| `contracts/` | `WebAuthnLib` (verifica passkey con el precompile P-256), `RecoveryModule` (M-de-N, 48 h, cancelable), `SupportNetworkRegistry` | compilan; probados en EVM local |
| `scripts/activar.js` | parchea `SmartAccount.sol`, compila y despliega Registry, RecoveryModule y AccountFactory v3 (`--ejecutar`) | probado en simulación con stubs |
| `scripts/limpieza.js` | estado, `claimRetractHold`, barrido de wallets de prueba, prueba de bienvenida (simulación por defecto) | sintaxis validada; sin correr contra la cadena |
| `relay/relay-worker.js` | relé de bundler (llave de Pimlico como secreto, límites por cuenta) | rechazos probados; sin publicar |
| `ui/` | app sin servidor: cuenta con passkey, bienvenida, publicar, comprar, confirmar, recuperación | probada en Chromium con RPC simulado |
| `tests/` | `test2.mjs`: registro + módulo (10 escenarios). Requiere `npm i solc ethers @ethereumjs/evm @ethereumjs/common @ethereumjs/statemanager @ethereumjs/util` | pasa |

## Para activar
1. `cd ~/mocoa-deploy/AccountAbstraction && node activar.js` (simulación) y luego `node activar.js --ejecutar`.
2. Pegar `FACTORY`, `NETWORK`, `RECOVERY` (salen en `config-ui.json`) y `RELAY`, `RP_ID`, `RETRACTO_CID` en `ui/config.json`.
3. Publicar el relé con `PIMLICO_API_KEY` como secreto y un KV `RL`.

## Supuestos sin verificar contra la cadena
`PAYMASTER_DATA` = `0x`; `FEE_ARB_BPS` 300 y `ENTREGA_SEG` 7 días; getter `purchases(uint256)` con `buyer` primero; enum de categorías de Marketplace v5; `queueRecoveryModule`/`applyRecoveryModule` de SmartAccount según las notas del proyecto.
