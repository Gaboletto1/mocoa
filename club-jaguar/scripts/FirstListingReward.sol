// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title FirstListingReward
/// @notice Recompensa de $50.000 COP en JAG a cada Clubber por su primera publicación en el Marketplace.
///         El valor en JAG se calcula al reclamar con el precio vigente del PriceRegistry (igual que las compras del
///         Marketplace v6). Se paga desde la wallet de Reserve con el mismo mecanismo de WelcomeModuleV2: la Reserve
///         le aprueba al módulo un monto y ese monto ES el presupuesto. Sin llaves de administrador: para pausarlo
///         basta que la Reserve ponga su approve en cero.
///         Una sola recompensa por CÉDULA, no por wallet: ComplyKYC no deja leer el docHash desde otro contrato ni
///         impide que una cédula verifique varias wallets, así que el módulo lleva su propio registro
///         wallet -> cédula, que escribe solo la wallet de compliance al otorgar el KYC.
interface IMarketV7 {
    function listings(uint256 id) external view returns (
        address seller, uint256 priceCOPCents, uint8 kycLevelRequired, uint8 category, uint8 condition,
        uint256 extendedWarrantyDays, bool requiresWarning, bool active, uint256 stock, string memory metadataURI);
}
interface IMarketPur {
    function purchases(uint256 purchaseId) external view returns (uint256 listingId, address buyer, uint256 escrowTxId, bool claimed, uint256 priceJAG);
}
interface IEscrowSt {
    function getCore(uint256 txId) external view returns (address, address, address, uint256, uint256, uint256, uint256, uint256, uint8 status, uint8);
}
interface IRetractSt {
    function terms(uint256 txId) external view returns (uint8, bool retractAllowed, uint256, uint256, uint256, uint256, uint256, uint8 phase);
    function retractTerms(uint256 txId) external view returns (bytes32);
}
interface IKyc { function hasLevel(address wallet, uint8 required) external view returns (bool); }
interface IPrices { function getJAGPrice() external view returns (uint256 priceCOPCents, uint256, uint256, uint256, uint256); }
interface IJagToken { function transferFrom(address from, address to, uint256 amount) external returns (bool); }

contract FirstListingReward {
    IMarketV7 public immutable market;
    IKyc      public immutable kyc;
    IJagToken public immutable jag;
    IPrices   public immutable prices;
    address   public immutable reserve;
    uint256   public immutable minListingCopCents; // precio mínimo del anuncio para que cuente (evita anuncios de relleno)

    uint256 public constant REWARD_COP_CENTS = 5_000_000;   // $50.000 COP
    uint256 public constant MAX_REWARD_JAG   = 1_000 ether; // tope duro por reclamo si el precio del JAG se desplomara
    uint256 public constant RATE_SCALE_NOTE  = 1;           // getJAGPrice()[0] viene en centavos de peso por JAG (14716 = $147,16)

    IEscrowSt  public immutable escrow;   // para leer el estado de la venta
    IRetractSt public immutable retract;  // para saber si la venta se devolvió por retracto
    mapping(bytes32 => bool)    public docSaleUsed; // la cédula ya cobró su premio por primera venta
    address   public immutable compliance;          // quien registra la cédula de cada wallet (la misma que otorga el KYC)
    mapping(address => bytes32) public docOf;      // wallet -> hash de la cédula
    mapping(bytes32 => bool)    public docUsed;    // la cédula ya cobró su recompensa

    event SaleRewarded(address indexed seller, uint256 indexed purchaseId, uint256 jagAmount, uint256 rateCopCents);
    event DocRegistered(address indexed wallet, bytes32 indexed docHash);

    event Rewarded(address indexed clubber, uint256 indexed listingId, uint256 jagAmount, uint256 rateCopCents);

    constructor(address _market, address _kyc, address _jag, address _prices, address _reserve, uint256 _minListingCopCents, address _compliance, address _escrow, address _retract) {
        require(_market != address(0) && _kyc != address(0) && _jag != address(0) && _prices != address(0) && _reserve != address(0) && _compliance != address(0) && _escrow != address(0) && _retract != address(0), "R0");
        escrow = IEscrowSt(_escrow); retract = IRetractSt(_retract);
        compliance = _compliance;
        market = IMarketV7(_market); kyc = IKyc(_kyc); jag = IJagToken(_jag); prices = IPrices(_prices);
        reserve = _reserve; minListingCopCents = _minListingCopCents;
    }

    /// @notice La wallet de compliance asocia la cédula (hash) a la wallet al otorgar el KYC. No se puede cambiar tras cobrar.
    function registrar(address wallet, bytes32 docHash) external {
        require(msg.sender == compliance, "R8");
        require(docHash != bytes32(0), "R7");
        require(!docUsed[docOf[wallet]], "R1");
        docOf[wallet] = docHash;
        emit DocRegistered(wallet, docHash);
    }

    /// @notice ¿Esta wallet tiene cédula registrada y esa cédula aún no cobró? Solo lectura.
    function puedeReclamar(address wallet) public view returns (bool) {
        bytes32 d = docOf[wallet];
        return d != bytes32(0) && !docUsed[d];
    }

    /// @notice Compatibilidad: true si la cédula de esta wallet ya cobró.
    function claimed(address wallet) external view returns (bool) { return docUsed[docOf[wallet]]; }

    /// @notice JAG que se pagarían hoy por la recompensa. Solo lectura.
    function quote() public view returns (uint256) {
        (uint256 rate,,,,) = prices.getJAGPrice();
        require(rate > 0, "R4");
        uint256 amount = (REWARD_COP_CENTS * 1 ether) / rate;
        require(amount > 0 && amount <= MAX_REWARD_JAG, "R4");
        return amount;
    }

    /// @notice El Clubber reclama por una publicación suya vigente. Una sola vez por wallet.
    function claim(uint256 listingId) external returns (uint256 amount) {
        bytes32 d = docOf[msg.sender];
        require(d != bytes32(0), "R7");
        require(!docUsed[d], "R1");
        require(kyc.hasLevel(msg.sender, 1), "R2");
        (address seller, uint256 priceCop,,,,,, bool active, uint256 stock,) = market.listings(listingId);
        require(seller == msg.sender && active && stock > 0, "R3");
        require(priceCop >= minListingCopCents, "R5");
        amount = quote();
        docUsed[d] = true;
        require(jag.transferFrom(reserve, msg.sender, amount), "R6");
        (uint256 rate,,,,) = prices.getJAGPrice();
        emit Rewarded(msg.sender, listingId, amount, rate);
    }

    // ---- Premio por primera venta ----

    /// @dev 0 = se puede pagar. Una venta cuenta cuando el vendedor ya cobró de verdad: Escrow en Confirmed, sin retracto
    ///      ejercido (retractTerms vacío; retract() lo escribe y nunca se borra) y, si hubo ventana de retracto, ya cerrada.
    function _ventaCodigo(uint256 purchaseId, address who) internal view returns (uint8) {
        (uint256 listingId, address buyer, uint256 txId,,) = IMarketPur(address(market)).purchases(purchaseId);
        if (buyer == address(0)) return 2;
        (address seller, uint256 priceCop,,,,,,,,) = market.listings(listingId);
        if (seller != who) return 1;
        (,,,,,,,, uint8 st,) = escrow.getCore(txId);
        if (st != 2) return 3;
        if (retract.retractTerms(txId) != bytes32(0)) return 4;
        (, bool allowed,,,,,, uint8 phase) = retract.terms(txId);
        if (!(phase == 5 || (phase == 1 && !allowed))) return 5; // Closed, o Retractable sin derecho de retracto (se pagó directo)
        bytes32 ds = docOf[seller];
        if (ds == bytes32(0) || docSaleUsed[ds]) return 6;
        bytes32 db = docOf[buyer];
        if (db == bytes32(0) || db == ds) return 7; // el comprador debe ser otra persona, con cédula registrada
        if (priceCop < minListingCopCents) return 8;
        if (!kyc.hasLevel(seller, 1)) return 9;
        return 0;
    }

    function puedeReclamarVenta(uint256 purchaseId, address who) external view returns (bool) { return _ventaCodigo(purchaseId, who) == 0; }

    /// @notice El vendedor reclama su premio por la primera venta ya cobrada. Una vez por cédula.
    function claimSale(uint256 purchaseId) external returns (uint256 amount) {
        uint8 c = _ventaCodigo(purchaseId, msg.sender);
        if (c != 0) revert(string(abi.encodePacked("V", bytes1(uint8(48) + c))));
        amount = quote();
        docSaleUsed[docOf[msg.sender]] = true;
        require(jag.transferFrom(reserve, msg.sender, amount), "R6");
        (uint256 rate,,,,) = prices.getJAGPrice();
        emit SaleRewarded(msg.sender, purchaseId, amount, rate);
    }
}
