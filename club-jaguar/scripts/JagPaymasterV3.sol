// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title JagPaymasterV3
/// @notice v3: la v2 pagaba gas a cualquier cuenta sin mirar qué hacía la operación (una operación VACÍA con preVerificationGas de 1e12
///         le sacó 12 POL al depósito). La v3 solo patrocina operaciones del Club: (1) el callData debe ser execute/executeBatch de la
///         cuenta y todos sus destinos deben estar en la lista de contratos permitidos (o ser la propia cuenta); (2) costo máximo,
///         preVerificationGas y precio de gas acotados; (3) el fallback de la reserva exige además KYC >= 1. No limita el número de
///         operaciones ni el volumen: cualquier Clubber verificado opera cuanto quiera.
/// @notice v2: corrige la escala del precio en USD (la v1 cobraba 1.000.000 de veces menos) y cae a la reserva
///         cuando la cuenta tiene JAG pero no aprobó al paymaster. El resto es igual a la v1.
/// @notice Paymaster ERC-4337 v0.7 para Mocoa Protocol: permite que los usuarios
///         paguen gas en JAG en vez de POL. El costo en JAG se calcula en tiempo
///         real en cada validación, consultando:
///           - PriceRegistry v2 (getJAGPrice) para el precio de JAG en USD.
///           - Chainlink POL/USD feed (0xAB594600376Ec9fD91F8e885dADF0CE036862dE0,
///             Polygon Mainnet, verificado) para convertir el costo de gas en POL a USD.
///         Cero precios hardcoded — coherente con el principio de que AI/PriceRegistry
///         fija todos los precios del ecosistema, sin excepción para el Paymaster.
///
///         Protocol Reserve NO subsidia por defecto: solo entra como fallback
///         explícito y acotado (RESERVE_FALLBACK_LIMIT transacciones por cuenta)
///         cuando el usuario aún no tiene JAG suficiente — análogo en espíritu al
///         1 JAG de bienvenida de WelcomeModule, nunca un sumidero abierto.

/// @dev Mismo formato PackedUserOperation que SmartAccount.sol (EntryPoint v0.7
///      canónico de Polygon Mainnet: 0x0000000071727De22E5E9d8BAf0edAc6f37da032).
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

interface IEntryPointStake {
    function depositTo(address account) external payable;
    function balanceOf(address account) external view returns (uint256);
    function withdrawTo(address payable withdrawAddress, uint256 amount) external;
}

/// @dev Interfaz mínima contra PriceRegistry v2 real
///      (0x519EB5229868D133450E89E6E0b6A3ae150B1713) — firma confirmada en
///      ~/mocoa-deploy/PriceRegistry.sol, no inventada.
interface IPriceRegistry {
    function getJAGPrice() external view returns (
        uint256 priceCOPCents,
        uint256 priceUSDCents,
        uint256 capa1COPCents,
        uint256 capa2COPCents,
        uint256 capa3COPCents
    );
}

/// @dev Chainlink AggregatorV3Interface estándar.
interface IChainlinkFeed {
    function latestRoundData() external view returns (
        uint80 roundId,
        int256 answer,
        uint256 startedAt,
        uint256 updatedAt,
        uint80 answeredInRound
    );
    function decimals() external view returns (uint8);
}

interface IComplyKYC {
    function getLevel(address wallet) external view returns (uint8);
}

interface IJagToken {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

contract JagPaymasterV3 {
    enum PostOpMode { opSucceeded, opReverted, postOpReverted }

    error NotEntryPoint();
    error NotOwner();
    error StalePrice();
    error InsufficientJAG();
    error ZeroAddress();
    error NotVerified();
    error CostTooHigh();
    error FeeTooHigh();
    error GasTooHigh();
    error BadCallData();
    error TargetNotAllowed();

    address public immutable entryPoint;
    address public immutable priceRegistry;
    address public immutable jagToken;
    address public immutable polUsdFeed;
    address public immutable kyc;
    /// @notice Costo máximo (wei) de cualquier operación patrocinada. Ajustable por el dueño.
    uint256 public maxOpCost = 4 ether;
    /// @notice preVerificationGas máximo declarable (una operación normal usa menos de 100.000). Ajustable por el dueño.
    uint256 public maxPreVerificationGas = 300_000;
    /// @notice Contratos del Club a los que una operación patrocinada puede llamar. Lo mantiene el dueño al desplegar contratos nuevos.
    mapping(address => bool) public allowedTarget;
    event TargetSet(address indexed target, bool allowed);
    bytes4 private constant EXECUTE = bytes4(keccak256("execute(address,uint256,bytes)"));
    bytes4 private constant EXECUTE_BATCH = bytes4(keccak256("executeBatch(address[],uint256[],bytes[])"));
    /// @notice Precio de gas máximo (wei por unidad) que una operación patrocinada por la reserva puede declarar. Un precio inflado hace que
    ///         el paymaster pague de más al beneficiario del bundle (la v2 perdió 12 POL en una operación así). Ajustable por el dueño.
    uint256 public maxFeeCap = 3000 gwei;
    /// @notice Propina máxima (maxPriorityFeePerGas) que una operación patrocinada puede declarar. El precio efectivo que se paga es
    ///         min(maxFeePerGas, basefee + propina): acotar la propina impide inflar el precio pagado al beneficiario. Ajustable por el dueño.
    uint256 public maxPriorityCap = 200 gwei;
    address public owner;

    /// @notice Precio del feed Chainlink se rechaza si tiene más de esta
    ///         antigüedad — evita cobrar con un precio POL/USD desactualizado.
    uint256 public constant MAX_PRICE_STALENESS = 1 hours;

    /// @notice Límite de transacciones que Protocol Reserve puede cubrir por
    ///         cuenta cuando el usuario no tiene JAG suficiente todavía.
    ///         Acotado y explícito, nunca subsidio por defecto.
    uint256 public constant RESERVE_FALLBACK_LIMIT = 3;

    /// @notice Rango de precio del JAG aceptado, en USD con 18 decimales ($0,001 a $100).
    uint256 public constant MIN_JAG_PRICE_USD18 = 1e15;
    uint256 public constant MAX_JAG_PRICE_USD18 = 100e18;

    mapping(address => uint256) public reserveFallbacksUsed;

    event GasChargedInJAG(address indexed account, uint256 jagAmount, uint256 actualGasCostWei);
    event ReserveFallbackUsed(address indexed account, uint256 fallbackNumber);

    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert NotEntryPoint();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(
        address _entryPoint,
        address _priceRegistry,
        address _jagToken,
        address _polUsdFeed,
        address _kyc,
        address[] memory _allowed
    ) {
        if (
            _entryPoint == address(0) ||
            _priceRegistry == address(0) ||
            _jagToken == address(0) ||
            _polUsdFeed == address(0) ||
            _kyc == address(0)
        ) revert ZeroAddress();

        entryPoint = _entryPoint;
        priceRegistry = _priceRegistry;
        jagToken = _jagToken;
        polUsdFeed = _polUsdFeed;
        kyc = _kyc;
        owner = msg.sender;
        for (uint256 i; i < _allowed.length; i++) { allowedTarget[_allowed[i]] = true; emit TargetSet(_allowed[i], true); }
    }

    /// @dev Convierte un costo en POL (wei) a su equivalente en JAG (18 decimales),
    ///      consultando precios reales en cada llamada — sin cache, sin hardcode.
    function _polWeiToJag(uint256 polWei) internal view returns (uint256 jagAmount) {
        (, int256 polUsdAnswer, , uint256 updatedAt, ) = IChainlinkFeed(polUsdFeed).latestRoundData();
        if (block.timestamp - updatedAt > MAX_PRICE_STALENESS) revert StalePrice();
        if (polUsdAnswer <= 0) revert StalePrice();

        uint8 feedDecimals = IChainlinkFeed(polUsdFeed).decimals();

        (, uint256 jagPriceUSDCents, , , ) = IPriceRegistry(priceRegistry).getJAGPrice();
        if (jagPriceUSDCents == 0) revert StalePrice();

        // costoUSD en 18 decimales = polWei * precioPOLUSD / 10^feedDecimals
        uint256 costUSD18 = (polWei * uint256(polUsdAnswer)) / (10 ** feedDecimals);

        // getJAGPrice()[1] NO viene en centavos: el PriceRegistry lo calcula como priceCOPCents * 1e8 / trmCOPCents,
        // es decir USD con 8 decimales (4.680.661 = $0,0468). La v1 lo trataba como centavos (x * 1e16) y subestimaba
        // el cobro 1.000.000 de veces. Se lleva a 18 decimales con * 1e10 y se exige un precio verosímil
        // (entre $0,001 y $100): si el registro cambiara de escala, la operación revierte en vez de salir regalada.
        uint256 jagPriceUSD18 = jagPriceUSDCents * 1e10;
        if (jagPriceUSD18 < MIN_JAG_PRICE_USD18 || jagPriceUSD18 > MAX_JAG_PRICE_USD18) revert StalePrice();

        jagAmount = (costUSD18 * 1e18) / jagPriceUSD18;
    }

    /// @dev El callData debe ser execute o executeBatch de la cuenta, con todos los destinos permitidos (o la propia cuenta).
    function _checkCallData(address account, bytes calldata cd) internal view {
        if (cd.length < 4) revert BadCallData();
        bytes4 sel = bytes4(cd[:4]);
        if (sel == EXECUTE) {
            (address dest, , ) = abi.decode(cd[4:], (address, uint256, bytes));
            if (dest != account && !allowedTarget[dest]) revert TargetNotAllowed();
        } else if (sel == EXECUTE_BATCH) {
            (address[] memory ds, , ) = abi.decode(cd[4:], (address[], uint256[], bytes[]));
            if (ds.length == 0 || ds.length > 10) revert BadCallData();
            for (uint256 i; i < ds.length; i++) if (ds[i] != account && !allowedTarget[ds[i]]) revert TargetNotAllowed();
        } else {
            revert BadCallData();
        }
    }

    /// @notice Llamado por el EntryPoint antes de ejecutar el userOp. Precobra
    ///         el estimado en JAG (se ajusta exacto en postOp) o, si el usuario
    ///         no tiene JAG suficiente, usa el fallback acotado del Reserve.
    function validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32 /* userOpHash */,
        uint256 maxCost
    ) external onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        address account = userOp.sender;
        // Reglas para TODA operación patrocinada (cualquiera que sea quien paga): solo operaciones del Club y con gas acotado.
        if (maxCost > maxOpCost) revert CostTooHigh();
        if (userOp.preVerificationGas > maxPreVerificationGas) revert GasTooHigh();
        if (uint128(uint256(userOp.gasFees)) > maxFeeCap) revert FeeTooHigh();
        if (uint128(uint256(userOp.gasFees) >> 128) > maxPriorityCap) revert FeeTooHigh();
        _checkCallData(account, userOp.callData);
        uint256 jagNeeded = _polWeiToJag(maxCost);
        uint256 jagBalance = IJagToken(jagToken).balanceOf(account);

        // Se cobra en JAG solo si la cuenta tiene saldo Y aprobó al paymaster. Si le falta cualquiera de las dos,
        // entra el fallback acotado de la reserva (la v1 revertía y dejaba la cuenta bloqueada: la aprobación es
        // una operación más y su validación fallaba por lo mismo).
        bool pulled;
        if (jagBalance >= jagNeeded && IJagToken(jagToken).allowance(account, address(this)) >= jagNeeded) {
            try IJagToken(jagToken).transferFrom(account, address(this), jagNeeded) returns (bool ok) { pulled = ok; } catch { pulled = false; }
        }
        if (pulled) {
            context = abi.encode(account, jagNeeded, true);
        } else {
            // El fallback de la reserva (gas pagado con el depósito) es solo para cuentas verificadas (KYC >= 1).
            if (IComplyKYC(kyc).getLevel(account) < 1) revert NotVerified();
            if (reserveFallbacksUsed[account] >= RESERVE_FALLBACK_LIMIT) revert InsufficientJAG();
            reserveFallbacksUsed[account]++;
            emit ReserveFallbackUsed(account, reserveFallbacksUsed[account]);
            context = abi.encode(account, jagNeeded, false);
        }

        return (context, 0);
    }

    /// @notice Llamado por el EntryPoint después de ejecutar el userOp, con el
    ///         costo REAL de gas (no el estimado). Reembolsa a favor del usuario
    ///         si se le precobró de más; nunca cobra de más sin autorización previa.
    function postOp(
        PostOpMode /* mode */,
        bytes calldata context,
        uint256 actualGasCost,
        uint256 /* actualUserOpFeePerGas */
    ) external onlyEntryPoint {
        (address account, uint256 jagPrecharged, bool paidByUser) =
            abi.decode(context, (address, uint256, bool));

        uint256 actualJag = _polWeiToJag(actualGasCost);

        if (paidByUser && actualJag < jagPrecharged) {
            IJagToken(jagToken).transfer(account, jagPrecharged - actualJag);
        }
        // Si actualJag > jagPrecharged (gas subió durante ejecución), el Paymaster
        // absorbe la diferencia en vez de recobrar sin autorización previa del
        // usuario para ese monto adicional.
        //
        // Si lo cubrió el Reserve (paidByUser == false), el costo real en POL ya
        // salió del deposit del Paymaster en el EntryPoint. Protocol Reserve
        // repone ese deposit periódicamente vía transferencia administrada por
        // Gabriel — no hay pull automático on-chain desde la wallet de Reserve,
        // manteniendo el principio de "fallback explícito y acotado".

        emit GasChargedInJAG(account, actualJag, actualGasCost);
    }

    // ─── Gestión de deposit en el EntryPoint ────────────────────────────────
    function depositToEntryPoint() external payable onlyOwner {
        IEntryPointStake(entryPoint).depositTo{value: msg.value}(address(this));
    }

    function withdrawFromEntryPoint(address payable to, uint256 amount) external onlyOwner {
        IEntryPointStake(entryPoint).withdrawTo(to, amount);
    }

    function setMaxOpCost(uint256 v) external onlyOwner {
        maxOpCost = v;
    }

    function setMaxPreVerificationGas(uint256 v) external onlyOwner {
        maxPreVerificationGas = v;
    }

    function setAllowedTarget(address t, bool ok) external onlyOwner {
        allowedTarget[t] = ok;
        emit TargetSet(t, ok);
    }

    function setMaxFeeCap(uint256 v) external onlyOwner {
        maxFeeCap = v;
    }

    function setMaxPriorityCap(uint256 v) external onlyOwner {
        maxPriorityCap = v;
    }

    function withdrawJAG(address to, uint256 amount) external onlyOwner {
        IJagToken(jagToken).transfer(to, amount);
    }

    receive() external payable {}
}
