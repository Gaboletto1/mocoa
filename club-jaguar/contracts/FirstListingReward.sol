// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title FirstListingReward
/// @notice Recompensa de $50.000 COP en JAG a cada Clubber por su primera publicación en el Marketplace.
///         El valor en JAG se calcula al reclamar con el precio vigente del PriceRegistry (igual que las compras del
///         Marketplace v6). Se paga desde la wallet de Reserve con el mismo mecanismo de WelcomeModuleV2: la Reserve
///         le aprueba al módulo un monto y ese monto ES el presupuesto. Sin llaves de administrador: para pausarlo
///         basta que la Reserve ponga su approve en cero.
interface IMarketV6 {
    function listings(uint256 id) external view returns (
        address seller, uint256 priceCOPCents, uint8 kycLevelRequired, uint8 category, uint8 condition,
        uint256 extendedWarrantyDays, bool requiresWarning, bool active, bool sold, string memory metadataURI);
}
interface IKyc { function hasLevel(address wallet, uint8 required) external view returns (bool); }
interface IPrices { function getJAGPrice() external view returns (uint256 priceCOPCents, uint256, uint256, uint256, uint256); }
interface IJagToken { function transferFrom(address from, address to, uint256 amount) external returns (bool); }

contract FirstListingReward {
    IMarketV6 public immutable market;
    IKyc      public immutable kyc;
    IJagToken public immutable jag;
    IPrices   public immutable prices;
    address   public immutable reserve;
    uint256   public immutable minListingCopCents; // precio mínimo del anuncio para que cuente (evita anuncios de relleno)

    uint256 public constant REWARD_COP_CENTS = 5_000_000;   // $50.000 COP
    uint256 public constant MAX_REWARD_JAG   = 1_000 ether; // tope duro por reclamo si el precio del JAG se desplomara
    uint256 public constant RATE_SCALE_NOTE  = 1;           // getJAGPrice()[0] viene en centavos de peso por JAG (14716 = $147,16)

    mapping(address => bool) public claimed;

    event Rewarded(address indexed clubber, uint256 indexed listingId, uint256 jagAmount, uint256 rateCopCents);

    constructor(address _market, address _kyc, address _jag, address _prices, address _reserve, uint256 _minListingCopCents) {
        require(_market != address(0) && _kyc != address(0) && _jag != address(0) && _prices != address(0) && _reserve != address(0), "R0");
        market = IMarketV6(_market); kyc = IKyc(_kyc); jag = IJagToken(_jag); prices = IPrices(_prices);
        reserve = _reserve; minListingCopCents = _minListingCopCents;
    }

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
        require(!claimed[msg.sender], "R1");
        require(kyc.hasLevel(msg.sender, 1), "R2");
        (address seller, uint256 priceCop,,,,,, bool active, bool sold,) = market.listings(listingId);
        require(seller == msg.sender && active && !sold, "R3");
        require(priceCop >= minListingCopCents, "R5");
        amount = quote();
        claimed[msg.sender] = true;
        require(jag.transferFrom(reserve, msg.sender, amount), "R6");
        (uint256 rate,,,,) = prices.getJAGPrice();
        emit Rewarded(msg.sender, listingId, amount, rate);
    }
}
