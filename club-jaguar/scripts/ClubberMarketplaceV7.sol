// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title ClubberMarketplace v7
/// @notice Como v6 (precio en pesos, JAG al comprar, tope del comprador, banda de tasa), pero cada anuncio tiene
///         CANTIDAD (stock): una publicación puede vender varias unidades. Cada compra tiene su propio registro
///         (purchaseId), su propio Escrow, su recepción, su retracto y su ítem. Antes el anuncio guarda el precio en PESOS (centavos de COP) y los JAG se
///         calculan AL COMPRAR con el PriceRegistry. El comprador fija un tope (maxPriceJAG) y la
///         tasa debe mantenerse dentro de una banda respecto a un ancla diaria. No custodia JAG.
/// @dev Compilar con --optimize --optimize-runs 1

interface IJagToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}
interface IComplyKYC { function hasLevel(address wallet, uint8 required) external view returns (bool); }
interface IReferral { function chainCostFor(address user, uint256 amount) external view returns (uint256); }
interface IPriceRegistry {
    function getJAGPrice() external view returns (uint256 priceCOPCents, uint256 priceUSDCents, uint256 capa1, uint256 capa2, uint256 capa3);
}
interface IEscrowCore {
    function createTransaction(address seller, uint256 amount, uint256 feeArbBPS, uint256 deliverySeconds, uint8 kycRequired, address onBehalfOf) external returns (uint256);
    function getCore(uint256 txId) external view returns (
        address buyer, address realBuyer, address seller, uint256 amount,
        uint256 sellerAmount, uint256 feeProtocol, uint256 feeSocial,
        uint256 feeArbitration, uint8 status, uint8 kycRequired
    );
    function confirmDelivery(uint256 txId) external;
    function autoRelease(uint256 txId) external;
    function openDispute(uint256 txId) external;
    function resolveDispute(uint256 txId) external;
    function approveCancellation(uint256 txId) external;
}
interface IRetractWarranty {
    function setTerms(uint256 txId, uint8 cond, bool retractOK, uint256 extraDays, uint256 arbFee) external;
    function startWindows(uint256 txId) external;
}

contract ClubberMarketplaceV7 {

    enum Category { Physical, Perishable, Custom, DigitalSealed, Periodical, Service, Experience }

    struct Listing {
        address  seller;
        uint256  priceCOPCents;          // precio en centavos de peso colombiano
        uint8    kycLevelRequired;
        Category category;
        uint8    condition;              // 0 New · 1 Used · 2 Refurbished · 3 NotApplicable
        uint256  extendedWarrantyDays;
        bool     requiresWarning;
        bool     active;
        uint256  stock;                  // unidades disponibles; al llegar a 0 el anuncio se cierra
        string   metadataURI;
    }

    struct Purchase { uint256 listingId; address buyer; uint256 escrowTxId; bool claimed; uint256 priceJAG; }

    uint256 public constant BAND_PCT   = 20;      // la tasa no puede alejarse mas de 20 % del ancla
    uint256 public constant ANCHOR_AGE = 1 days;  // el ancla se renueva como maximo una vez al dia
    uint256 public constant STALE_AFTER = 1 days; // si el mercado se mueve de verdad, cualquiera puede re-anclar tras 1 dia

    IEscrowCore      public immutable escrow;
    IComplyKYC       public immutable complyKYC;
    IJagToken        public immutable jagToken;
    IReferral        public immutable referral;
    IRetractWarranty public immutable holdModule;
    IPriceRegistry   public immutable priceRegistry;
    /// @dev getJAGPrice() devuelve centavos de COP por JAG multiplicados por rateScale.
    uint256          public immutable rateScale;

    uint256 public anchorRate;
    uint256 public anchorAt;

    Listing[] public listings;
    Purchase[] public purchases;                       // el id de compra es su posición
    mapping(uint256 => uint256)  public escrowTxToPurchase;
    mapping(uint256 => mapping(address => uint256)) public balanceOf;
    mapping(address => mapping(uint256 => bool))    public warningAcknowledged;

    event ListingCreated(uint256 indexed listingId, address indexed seller, uint256 priceCOPCents, Category category, uint8 condition, uint256 stock);
    event ListingCancelled(uint256 indexed listingId);
    event ListingUpdated(uint256 indexed listingId, uint256 priceCOPCents, uint256 stock, bool active);
    event WarningAcknowledged(address indexed user, uint256 indexed listingId);
    event PurchaseCreated(uint256 indexed purchaseId, uint256 indexed listingId, address indexed buyer, uint256 escrowTxId, uint256 priceJAG);
    event ItemClaimed(uint256 indexed purchaseId, address indexed to);
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value);

    constructor(address _escrow, address _complyKYC, address _jagToken, address _referral,
                address _holdModule, address _priceRegistry, uint256 _rateScale) {
        require(_escrow != address(0) && _complyKYC != address(0) && _jagToken != address(0) &&
                _referral != address(0) && _holdModule != address(0) && _priceRegistry != address(0) && _rateScale > 0, "M0");
        escrow        = IEscrowCore(_escrow);
        complyKYC     = IComplyKYC(_complyKYC);
        jagToken      = IJagToken(_jagToken);
        referral      = IReferral(_referral);
        holdModule    = IRetractWarranty(_holdModule);
        priceRegistry = IPriceRegistry(_priceRegistry);
        rateScale     = _rateScale;
    }

    function _retractAllowed(Category cat) internal pure returns (bool) {
        return cat == Category.Physical || cat == Category.Service || cat == Category.Experience;
    }

    /// @dev JAG (18 decimales) equivalentes a un precio en centavos de COP, redondeando hacia arriba.
    function _toJAG(uint256 copCents, uint256 rate) internal view returns (uint256) {
        uint256 n = copCents * rateScale * 1e18;
        return (n + rate - 1) / rate;
    }

    /// @notice Cuanto cobraria hoy el anuncio, en JAG. Solo lectura.
    function quote(uint256 listingId) external view returns (uint256) {
        (uint256 rate,,,,) = priceRegistry.getJAGPrice();
        require(rate > 0, "M10");
        return _toJAG(listings[listingId].priceCOPCents, rate);
    }

    function createListing(
        uint256 priceCOPCents, uint8 kycLevelRequired, Category category, uint8 condition,
        uint256 extendedWarrantyDays, bool requiresWarning, uint256 quantity, string calldata metadataURI
    ) external returns (uint256 listingId) {
        require(priceCOPCents > 0, "M1");
        require(quantity >= 1 && quantity <= 10000, "M14");
        require(complyKYC.hasLevel(msg.sender, kycLevelRequired), "M2");
        if (category == Category.Service || category == Category.Experience) {
            require(condition == 3, "M3");
        } else {
            require(condition < 3, "M4");
        }
        listingId = listings.length;
        listings.push(Listing({
            seller: msg.sender, priceCOPCents: priceCOPCents, kycLevelRequired: kycLevelRequired,
            category: category, condition: condition, extendedWarrantyDays: extendedWarrantyDays,
            requiresWarning: requiresWarning, active: true, stock: quantity, metadataURI: metadataURI
        }));
        emit ListingCreated(listingId, msg.sender, priceCOPCents, category, condition, quantity);
    }

    function cancelListing(uint256 listingId) external {
        Listing storage l = listings[listingId];
        require(msg.sender == l.seller, "M5");
        require(l.active, "M6");
        l.active = false; // cierra las unidades que queden; las ya compradas siguen su curso
        emit ListingCancelled(listingId);
    }

    /// @notice El vendedor edita su anuncio: precio, cantidad (reponer o reducir), metadatos, y lo pausa o reanuda.
    ///         Las condiciones legales (categoría, condición, garantía) no cambian. Las compras ya hechas no se tocan:
    ///         el comprador siempre fija su tope (maxPriceJAG), así que un cambio de precio no lo puede perjudicar.
    function updateListing(uint256 listingId, uint256 priceCOPCents, uint256 stock, string calldata metadataURI, bool active) external {
        Listing storage l = listings[listingId];
        require(msg.sender == l.seller, "M5");
        require(priceCOPCents > 0, "M1");
        require(stock <= 10000, "M14");
        require(!active || stock > 0, "M15");
        l.priceCOPCents = priceCOPCents; l.stock = stock; l.metadataURI = metadataURI; l.active = active;
        emit ListingUpdated(listingId, priceCOPCents, stock, active);
    }

    function acknowledgeWarning(uint256 listingId) external {
        require(listings[listingId].active, "M6");
        warningAcknowledged[msg.sender][listingId] = true;
        emit WarningAcknowledged(msg.sender, listingId);
    }

    /// @dev Lee la tasa, exige que siga dentro de la banda del ancla y renueva el ancla si ya tiene un dia.
    function _rate() internal returns (uint256 rate) {
        (rate,,,,) = priceRegistry.getJAGPrice();
        require(rate > 0, "M10");
        if (anchorRate == 0) { anchorRate = rate; anchorAt = block.timestamp; return rate; }
        require(rate * 100 <= anchorRate * (100 + BAND_PCT) && rate * 100 >= anchorRate * (100 - BAND_PCT), "M11");
        if (block.timestamp >= anchorAt + ANCHOR_AGE) { anchorRate = rate; anchorAt = block.timestamp; }
    }

    /// @notice Sale del bloqueo si la tasa real quedo fuera de la banda por mas de 1 dia (cambio de mercado,
    ///         no un error puntual del oraculo, que se corrige en ese plazo). Cualquiera puede llamarla.
    function reanchor() external {
        require(block.timestamp >= anchorAt + STALE_AFTER, "M13");
        (uint256 rate,,,,) = priceRegistry.getJAGPrice();
        require(rate > 0, "M10");
        anchorRate = rate; anchorAt = block.timestamp;
    }

    /// @return escrowTxId el id del Escrow; el id de compra es purchases.length - 1 (también en el evento).
    function purchase(uint256 listingId, uint256 feeArbitrationBPS, uint256 deliverySeconds, uint256 maxPriceJAG)
        external returns (uint256 escrowTxId)
    {
        Listing storage l = listings[listingId];
        require(l.active && l.stock > 0, "M6");
        require(complyKYC.hasLevel(msg.sender, l.kycLevelRequired), "M2");
        if (l.requiresWarning) require(warningAcknowledged[msg.sender][listingId], "M8");

        uint256 price = _toJAG(l.priceCOPCents, _rate());
        require(price > 0 && price <= maxPriceJAG, "M12");

        uint256 feeArb  = (price * feeArbitrationBPS) / 10000;
        uint256 refCost = referral.chainCostFor(msg.sender, price);
        uint256 total   = price + feeArb + refCost;
        require(jagToken.transferFrom(msg.sender, address(this), total), "M9");
        require(jagToken.approve(address(escrow), total), "M9");

        l.stock -= 1;
        if (l.stock == 0) l.active = false;
        escrowTxId = escrow.createTransaction(l.seller, price, feeArbitrationBPS, deliverySeconds, l.kycLevelRequired, msg.sender);
        uint256 purchaseId = purchases.length;
        purchases.push(Purchase({ listingId: listingId, buyer: msg.sender, escrowTxId: escrowTxId, claimed: false, priceJAG: price }));
        escrowTxToPurchase[escrowTxId] = purchaseId;

        holdModule.setTerms(escrowTxId, l.condition, _retractAllowed(l.category), l.extendedWarrantyDays, feeArb);
        emit PurchaseCreated(purchaseId, listingId, msg.sender, escrowTxId, price);
    }

    // ---- Proxies del comprador (por id de compra) ----

    function confirmReceipt(uint256 purchaseId) external {
        require(msg.sender == purchases[purchaseId].buyer, "MA");
        uint256 txId = purchases[purchaseId].escrowTxId;
        escrow.confirmDelivery(txId);
        holdModule.startWindows(txId);
    }

    function triggerAutoRelease(uint256 purchaseId) external {
        require(purchases[purchaseId].buyer != address(0), "MB");
        uint256 txId = purchases[purchaseId].escrowTxId;
        escrow.autoRelease(txId);
        holdModule.startWindows(txId);
    }

    function disputePurchase(uint256 purchaseId) external {
        require(msg.sender == purchases[purchaseId].buyer, "MA");
        escrow.openDispute(purchases[purchaseId].escrowTxId);
    }

    function settlePurchaseDispute(uint256 purchaseId) external {
        require(purchases[purchaseId].buyer != address(0), "MB");
        escrow.resolveDispute(purchases[purchaseId].escrowTxId);
    }

    function cancelPurchase(uint256 purchaseId) external {
        require(msg.sender == purchases[purchaseId].buyer, "MA");
        escrow.approveCancellation(purchases[purchaseId].escrowTxId);
    }

    // ---- Entrega del item ----

    function claimItem(uint256 purchaseId) external {
        Purchase storage p = purchases[purchaseId];
        require(p.buyer == msg.sender, "MA");
        require(!p.claimed,            "MC");
        (,,,,,,,, uint8 st,) = escrow.getCore(p.escrowTxId);
        require(st == 2 || st == 7 || st == 4, "MD");
        _mint(purchaseId, p.buyer);
    }

    function _mint(uint256 purchaseId, address to) internal {
        purchases[purchaseId].claimed = true;
        balanceOf[purchaseId][to] = 1;
        emit TransferSingle(msg.sender, address(0), to, purchaseId, 1);
        emit ItemClaimed(purchaseId, to);
    }

    function retractAllowedFor(uint256 listingId) external view returns (bool) {
        return _retractAllowed(listings[listingId].category);
    }

    function listingCount()  external view returns (uint256) { return listings.length; }
    function purchaseCount() external view returns (uint256) { return purchases.length; }
    /// @notice Metadatos del ítem comprado (id de compra).
    function uri(uint256 purchaseId) external view returns (string memory) { return listings[purchases[purchaseId].listingId].metadataURI; }
    function moduleName()    external pure returns (string memory) { return "ClubberMarketplaceV7"; }
    function moduleVersion() external pure returns (uint256)       { return 7; }
}
