// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title RetractWarranty V3
/// @dev V3 = V2 + (1) la garantia se reclama con el precio ya liquidado, no solo en fase Closed: cubre lo que nunca se retiene
///      (servicios, perecederos, a la medida, digitales, suscripciones); (2) startWindows solo tras la confirmacion y una sola vez:
///      antes, cualquiera podia arrancar el plazo de retracto antes de la entrega y alargar la garantia llamandola otra vez.
/// @dev V2 = V1 + retracto de servicios (solo antes de que el vendedor marque entregado; sin retencion despues)
///      + correccion: el vendedor no puede cobrar un pago retenido antes de que corran los plazos (retractDeadline 0).
/// @notice Retracto (Art. 47 Ley 1480/2011) y garantia legal (Art. 8) sobre las
///         compras del EscrowCore. NO custodia JAG: ordena al nucleo a quien pagar.
/// @dev Compilar con --optimize --optimize-runs 1

interface IEscrowCore {
function authorizedOperators(address op) external view returns (bool);
function getCore(uint256 txId) external view returns (
        address buyer, address realBuyer, address seller, uint256 amount,
        uint256 sellerAmount, uint256 feeProtocol, uint256 feeSocial,
        uint256 feeArbitration, uint8 status, uint8 kycRequired
    );
function releaseHeld(uint256 txId, address to, uint256 amount) external;
    function moduleHold(address from, uint256 amount) external;
    function moduleRelease(address to, uint256 amount) external;
    function moduleRefundArb(uint256 disputeId) external;
}

interface IArbitration {
function openDispute(uint256 escrowId, address claimant, address respondent, uint256 txAmount) external returns (uint256);
    function depositFee(uint256 disputeId, uint256 amount) external;        function escrowToDispute(uint256 escrowTxId) external view returns (uint256);
function getDisputeCore(uint256 id) external view returns (
uint256 escrowTxId, address claimant, address respondent,
        address assignedArbitrator, address winner, uint256 feeAmount,
        uint256 arbitratorFeeReceived, uint8 status
);
    function getDisputeTiming(uint256 id) external view returns (
        uint256 createdAt, uint256 acceptDeadline, uint256 resolveDeadline,
        uint256 resolvedAt, uint256 appealDeadline
    );
}
contract RetractWarranty {

uint256 public constant RETRACT_WINDOW  = 8 days;    // cubre los 5 habiles de ley
uint256 public constant RETURN_WINDOW   = 13 days;
    uint256 public constant WARRANTY_NEW    = 365 days;
uint256 public constant WARRANTY_USED   = 90 days;
    uint256 public constant COUNTER_WINDOW  = 5 days;
    uint256 public constant UNBLOCK_TIMEOUT = 30 days;
    uint256 public constant ADMIN_TIMELOCK  = 48 hours;

enum Condition { New, Used, Refurbished, NotApplicable }
enum Phase { None, Retractable, Retracted, ReturnDisputed, WarrantyOpen, Closed }

    struct Terms {
        Condition condition;
        bool      retractAllowed;
uint256   extraWarranty;
        uint256   retractDeadline;
uint256   returnDeadline;
        uint256   warrantyDeadline;         uint256   arbFeeBase;
        Phase     phase;
}

    IEscrowCore  public immutable escrow;
IArbitration public arbitration;
    address public admin;
address public pendingAdmin;
    uint256 public adminTransferExecuteAfter;
bool    public paused;

mapping(uint256 => Terms)   public terms;
mapping(uint256 => uint256) public partyFee;      // deposito de quien abrio
mapping(uint256 => address) public counterparty;
mapping(uint256 => uint256) public counterDeadline;
    mapping(uint256 => bool)    public counterDeposited;
mapping(uint256 => bytes32) public retractTerms;
mapping(uint256 => bool)    public started;        // los plazos ya arrancaron (una sola vez)
mapping(uint256 => bool)    public preRetracted;   // servicio: el comprador se retracto antes de la entrega
event ServiceRetracted(uint256 indexed txId, address indexed buyer, bytes32 termsHash);
mapping(uint256 => uint256) public disputeIdOf;

    mapping(address => bool)    public blocked;
mapping(address => address) public affectedBuyer;
mapping(address => uint256) public claimedResolvedAt;

    event TermsSet(uint256 indexed txId, Condition condition, bool retractAllowed, uint256 extraWarranty);      event Retracted(uint256 indexed txId, address indexed buyer, uint256 returnDeadline, bytes32 termsHash);
    event ReturnConfirmed(uint256 indexed txId, uint256 refunded);
event ReturnDisputedEvent(uint256 indexed txId, uint256 disputeId);     event SellerPaid(uint256 indexed txId, uint256 amount);
    event WarrantyClaimed(uint256 indexed txId, address indexed buyer, uint256 disputeId);
    event WarrantyResolved(uint256 indexed txId, address winner);
event CounterDeposited(uint256 indexed txId, address indexed by, uint256 amount);
event DefaultedByNonPayment(uint256 indexed txId, address indexed defaulter);
    event SellerBlocked(address indexed seller, address indexed buyer);
    event SellerUnblocked(address indexed seller, bool subsidiary);         event SellerClaimedResolution(address indexed seller, uint256 timestamp);

modifier onlyAdmin()  { require(msg.sender == admin, "a"); _; }         modifier notPaused()  { require(!paused, "b"); _; }

    constructor(address _escrow, address _arbitration, address _admin) {
        require(_escrow != address(0) && _arbitration != address(0) && _admin != address(0), "c");
escrow      = IEscrowCore(_escrow);
arbitration = IArbitration(_arbitration);
        admin       = _admin;
}

    function _buyer(uint256 txId)  internal view returns (address) { (,address b,,,,,,,,) = escrow.getCore(txId); return b; }
function _seller(uint256 txId) internal view returns (address) { (,,address s,,,,,,,) = escrow.getCore(txId); return s; }
    function _status(uint256 txId) internal view returns (uint8 st) { (,,,,,,,,st,) = escrow.getCore(txId); }
    function _held(uint256 txId)   internal view returns (uint256) { (,,,,uint256 h,,,,,) = escrow.getCore(txId); return h; }
function _amount(uint256 txId) internal view returns (uint256) { (,,,uint256 a,,,,,,) = escrow.getCore(txId); return a; }

    /// @notice El marketplace fija las condiciones al crear la compra.
    function setTerms(uint256 txId, Condition cond, bool retractOK, uint256 extraDays, uint256 arbFee)
external notPaused
    {
        require(terms[txId].phase == Phase.None, "Q");
        require(msg.sender == _seller(txId) || escrow.authorizedOperators(msg.sender) || msg.sender == admin, "l");
uint256 w = cond == Condition.New ? WARRANTY_NEW
: (cond == Condition.Used || cond == Condition.Refurbished) ? WARRANTY_USED : 0;
        terms[txId] = Terms({
condition: cond, retractAllowed: retractOK, extraWarranty: extraDays * 1 days,
retractDeadline: 0, returnDeadline: 0, warrantyDeadline: w + extraDays * 1 days,

arbFeeBase: arbFee, phase: Phase.Retractable
});
        emit TermsSet(txId, cond, retractOK, extraDays);
    }

    /// @notice El nucleo consulta esto al confirmar: si hay algo que vigilar, retiene.
function holdsFor(uint256 txId) external view returns (bool) { return _holds(txId); }

    function _holds(uint256 txId) internal view returns (bool) {
        Terms storage t = terms[txId];
        if (t.phase != Phase.Retractable) return false;
        if (preRetracted[txId]) return true;                       // servicio retractado antes de la entrega
        if (!t.retractAllowed) return false;
        return t.condition != Condition.NotApplicable;             // servicios: entregado = prestado, sin retencion
    }

    /// @dev Precio liquidado: o el modulo ya cerro la compra, o se pago al vendedor sin que nada quedara retenido.
    function _settled(uint256 txId) internal view returns (bool) {
        Phase ph = terms[txId].phase;
        if (ph == Phase.Closed) return true;
        return ph == Phase.Retractable && _status(txId) == 2 && !_holds(txId);
    }

    /// @notice Arranca los plazos. La llama el nucleo o cualquiera tras la confirmacion.
function startWindows(uint256 txId) external notPaused {
        Terms storage t = terms[txId];
require(t.phase == Phase.Retractable && !started[txId], "Q");
        uint8 st = _status(txId);
        require(st == 2 || st == 7, "SV8");                        // solo tras la confirmacion (Confirmed o Held)
        started[txId] = true;
if (t.retractAllowed) t.retractDeadline = block.timestamp + RETRACT_WINDOW;
if (t.warrantyDeadline > 0) t.warrantyDeadline += block.timestamp;
    }
// ---- Retracto ----

    /// @notice Servicios y experiencias: el comprador se retracta mientras el vendedor no haya marcado entregado.
    ///         El reembolso se ejecuta con settlePreRetract cuando la compra pasa a retenida.
    function retractService(uint256 txId, bytes32 termsHash) external notPaused {
        Terms storage t = terms[txId];
        require(msg.sender == _buyer(txId),                 "o");
        require(t.phase == Phase.Retractable,               "Q");
        require(t.retractAllowed,                           "I");
        require(t.condition == Condition.NotApplicable,     "SV1");  // solo servicios y experiencias
        require(_status(txId) == 0,                         "SV2");  // Active: el servicio aun no se ha prestado
        require(!preRetracted[txId],                        "SV3");
        require(termsHash != bytes32(0),                    "S");
        preRetracted[txId] = true;
        retractTerms[txId] = termsHash;
        emit ServiceRetracted(txId, msg.sender, termsHash);
    }

    /// @notice Cualquiera ejecuta el reembolso de un servicio retractado una vez el Escrow lo retiene.
    function settlePreRetract(uint256 txId) external notPaused {
        Terms storage t = terms[txId];
        require(preRetracted[txId],           "SV5");
        require(t.phase == Phase.Retractable, "Q");
        _refundBuyer(txId);
    }

    function retract(uint256 txId, bytes32 termsHash) external notPaused {
Terms storage t = terms[txId];
require(msg.sender == _buyer(txId),
"o");
require(t.phase == Phase.Retractable,
"Q");
require(t.retractAllowed,
"I");
require(t.condition != Condition.NotApplicable, "SV6");  // los servicios usan retractService
require(t.retractDeadline > 0 && block.timestamp <= t.retractDeadline, "J");
require(termsHash != bytes32(0),
"S");
t.phase = Phase.Retracted;
t.returnDeadline = block.timestamp + RETURN_WINDOW;
retractTerms[txId] = termsHash;
emit Retracted(txId, msg.sender, t.returnDeadline, termsHash);
    }

    function confirmReturn(uint256 txId) external notPaused {
        Terms storage t = terms[txId];
require(msg.sender == _seller(txId), "l");
require(t.phase == Phase.Retracted,  "K");
        _refundBuyer(txId);
}

function finalizeRetract(uint256 txId) external notPaused {
Terms storage t = terms[txId];
        require(t.phase == Phase.Retracted,
"K");
require(block.timestamp > t.returnDeadline,    "L");
        _refundBuyer(txId);
}
function _refundBuyer(uint256 txId) internal {
terms[txId].phase = Phase.Closed;
uint256 amt = _held(txId);
        escrow.releaseHeld(txId, _buyer(txId), amt);
emit ReturnConfirmed(txId, amt);
}
/// @notice El vendedor cobra al vencer el retracto sin que nadie lo ejerza.
function claimAfterRetract(uint256 txId) external notPaused {
Terms storage t = terms[txId];
require(msg.sender == _seller(txId),
"l");
require(t.phase == Phase.Retractable,
"Q");
require(!preRetracted[txId],                   "SV4");
require(t.retractDeadline > 0 && block.timestamp > t.retractDeadline, "J");
require(!blocked[msg.sender],
"f");
t.phase = Phase.Closed;
uint256 amt = _held(txId);
        escrow.releaseHeld(txId, msg.sender, amt);
emit SellerPaid(txId, amt);
    }

// ---- Devolucion disputada ----
function disputeReturn(uint256 txId) external notPaused {
Terms storage t = terms[txId];
        require(msg.sender == _seller(txId),
"l");
        require(t.phase == Phase.Retracted,
"K");
        require(block.timestamp <= t.returnDeadline,   "L");
uint256 fee = t.arbFeeBase;
        require(fee > 0, "P");
escrow.moduleHold(msg.sender, fee);
escrow.moduleRelease(address(arbitration), fee);
t.phase = Phase.ReturnDisputed;
uint256 dId = arbitration.openDispute(txId, msg.sender, _buyer(txId), _amount(txId));
disputeIdOf[txId]     = dId;
        partyFee[txId]        = fee;        counterparty[txId]    = _buyer(txId);
        counterDeadline[txId] = block.timestamp + COUNTER_WINDOW;
arbitration.depositFee(dId, fee);
emit ReturnDisputedEvent(txId, dId);
    }

    // ---- Garantia ----
function claimWarranty(uint256 txId) external notPaused {
Terms storage t = terms[txId];
require(msg.sender == _buyer(txId),
"o");
        require(_settled(txId), "Q");
require(started[txId], "SV7");                                     // los plazos arrancan con startWindows
require(t.warrantyDeadline > 0 && block.timestamp <= t.warrantyDeadline, "w");
        uint256 fee = t.arbFeeBase;
        require(fee > 0, "P");
        escrow.moduleHold(msg.sender, fee);
        escrow.moduleRelease(address(arbitration), fee);
        t.phase = Phase.WarrantyOpen;
        address s = _seller(txId);
uint256 dId = arbitration.openDispute(txId, msg.sender, s, _amount(txId));
disputeIdOf[txId]     = dId;
        partyFee[txId]        = fee;        counterparty[txId]    = s;
        counterDeadline[txId] = block.timestamp + COUNTER_WINDOW;
        arbitration.depositFee(dId, fee);
if (!blocked[s]) {

blocked[s] = true;

affectedBuyer[s] = msg.sender;
emit SellerBlocked(s, msg.sender);
}
        emit WarrantyClaimed(txId, msg.sender, dId);
    }

    // ---- Deposito de la contraparte e incomparecencia ----

function depositCounterFee(uint256 txId) external notPaused {
require(msg.sender == counterparty[txId],
"t");
require(!counterDeposited[txId],
"Q");
require(block.timestamp <= counterDeadline[txId],  "R");
uint256 fee = partyFee[txId];
        require(fee > 0, "P");
escrow.moduleHold(msg.sender, fee);
counterDeposited[txId] = true;
emit CounterDeposited(txId, msg.sender, fee);
}

function defaultByNonPayment(uint256 txId) external notPaused {
Terms storage t = terms[txId];
require(partyFee[txId] > 0,
"P");
require(!counterDeposited[txId],
"Q");
require(block.timestamp > counterDeadline[txId],   "R");
address defaulter = counterparty[txId];
        address winner = defaulter == _seller(txId) ? _buyer(txId) : _seller(txId);
partyFee[txId] = 0;
// el deposito de quien abrio esta en el arbitraje y vuelve a el;
// la contraparte no deposito, asi que aqui no hay nada que pagar
escrow.moduleRefundArb(disputeIdOf[txId]);
        if (t.phase == Phase.ReturnDisputed) {
t.phase = Phase.Closed;

escrow.releaseHeld(txId, winner, _held(txId));
} else {

t.phase = Phase.Closed;
        }
emit DefaultedByNonPayment(txId, defaulter);
    }
// ---- Cierre por fallo del arbitro ----
function _ruling(uint256 txId) internal view returns (address winner) {
        uint256 dId = disputeIdOf[txId];
        (uint256 srcTx,,,, address w,,, uint8 st) = arbitration.getDisputeCore(dId);
require(srcTx == txId, "C");
        require(st == 3 || st == 5, "N");
        if (st == 3) {

(,,,, uint256 ad) = arbitration.getDisputeTiming(dId);
require(block.timestamp > ad, "O");
}
        require(w != address(0), "N");
winner = w;
    }

    function resolveReturn(uint256 txId) external notPaused {
        Terms storage t = terms[txId];
require(t.phase == Phase.ReturnDisputed, "K");
require(counterDeposited[txId],
"R");
address winner = _ruling(txId);
t.phase = Phase.Closed;
        uint256 fee = partyFee[txId];
        partyFee[txId] = 0;
escrow.releaseHeld(txId, winner, _held(txId));
if (fee > 0) escrow.moduleRelease(winner, fee);
emit WarrantyResolved(txId, winner);
}

/// @notice La garantia no mueve el precio (ya se liquido): solo decide quien
///         tenia razon, devuelve su deposito al ganador y levanta el bloqueo.
function resolveWarranty(uint256 txId) external notPaused {
Terms storage t = terms[txId];
require(t.phase == Phase.WarrantyOpen, "Q");
require(counterDeposited[txId],        "R");
address winner = _ruling(txId);
t.phase = Phase.Closed;
uint256 fee = partyFee[txId];
partyFee[txId] = 0;
address s = _seller(txId);
if (fee > 0) escrow.moduleRelease(winner, fee);
if (winner == s && affectedBuyer[s] == _buyer(txId)) _unblock(s, false);
        emit WarrantyResolved(txId, winner);
    }

    // ---- Bloqueo del vendedor ----

    function declareResolved() external {
        require(blocked[msg.sender], "x");
        claimedResolvedAt[msg.sender] = block.timestamp;
        emit SellerClaimedResolution(msg.sender, block.timestamp);
}

function unblockSeller(address seller) external {
require(blocked[seller], "x");
        require(msg.sender == affectedBuyer[seller], "y");
        _unblock(seller, false);
    }

function unblockSubsidiary(address seller) external {
require(blocked[seller], "x");
        require(claimedResolvedAt[seller] > 0, "z");
require(block.timestamp > claimedResolvedAt[seller] + UNBLOCK_TIMEOUT, "A");
require(msg.sender == admin, "B");
_unblock(seller, true);         }

function _unblock(address seller, bool subsidiary) internal {
        blocked[seller] = false;
        affectedBuyer[seller] = address(0);
claimedResolvedAt[seller] = 0;
        emit SellerUnblocked(seller, subsidiary);
}

// ---- Vistas y admin ----
    function getTerms(uint256 txId) external view returns (Terms memory) { return terms[txId]; }
    function isBlocked(address s)   external view returns (bool) { return blocked[s]; }

    function setArbitration(address a) external onlyAdmin { require(a != address(0), "c"); arbitration = IArbitration(a); }
    function setPaused(bool p)         external onlyAdmin { paused = p; }

function initiateAdminTransfer(address newAdmin) external onlyAdmin {
require(newAdmin != address(0) && newAdmin != admin, "c");
        pendingAdmin = newAdmin;
adminTransferExecuteAfter = block.timestamp + ADMIN_TIMELOCK;
    }
function claimAdmin() external {        require(msg.sender == pendingAdmin && block.timestamp >= adminTransferExecuteAfter, "G");
        admin = pendingAdmin;
pendingAdmin = address(0);
    }

    function moduleName()    external pure returns (string memory) { return "RetractWarranty"; }
    function moduleVersion() external pure returns (uint256)       { return 3; }
}
