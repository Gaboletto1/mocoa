// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Registro de guardianes (SupportNetworkRegistry). Único requisito: esta vista.
interface ISupportNetwork {
    function guardiansOf(address user) external view returns (address[] memory guardians, uint8 threshold);
}
interface ISmartAccountRecovery { function rotateOwnerKey(bytes calldata newPubKey) external; }

/// Recuperación social M-de-N, sin custodia: nadie puede mover fondos; solo rotar la clave del dueño.
///  1. M guardianes aprueban la MISMA clave nueva (abi.encode(qx,qy)) dentro de la ventana de aprobación.
///  2. Al llegar a M arranca un retardo de 48 h en el que el dueño puede cancelar con su clave actual.
///  3. Pasado el retardo, cualquiera ejecuta (un relé lo automatiza) y se rota la clave.
contract RecoveryModule {
    uint64 public constant DELAY = 48 hours;
    uint64 public constant APPROVAL_WINDOW = 14 days;  // para juntar las M aprobaciones
    uint64 public constant EXECUTE_WINDOW = 7 days;    // después del retardo, para ejecutar

    ISupportNetwork public immutable network;

    struct Cand { uint64 first; uint32 epoch; uint8 count; bytes key; }
    struct Pending { bytes32 keyHash; uint64 ready; }

    mapping(address => mapping(bytes32 => Cand)) public cands;
    mapping(address => mapping(bytes32 => mapping(address => uint32))) private approvedEpoch; // epoch+1
    mapping(address => Pending) public pending;
    mapping(address => uint64) public resetAt; // aprobaciones iniciadas antes de este instante ya no valen

    event Approved(address indexed account, bytes32 indexed keyHash, address indexed guardian, uint8 count, uint8 threshold);
    event RecoveryStarted(address indexed account, bytes32 indexed keyHash, uint64 readyAt);
    event RecoveryCancelled(address indexed account);
    event Recovered(address indexed account, bytes32 indexed keyHash);

    constructor(address network_) { require(network_ != address(0), "R0"); network = ISupportNetwork(network_); }

    function approve(address account, bytes calldata newKey) external {
        require(newKey.length == 64, "R1"); // abi.encode(qx,qy)
        (address[] memory gs, uint8 th) = network.guardiansOf(account);
        require(th >= 2 && th <= gs.length, "R2");
        bool isG; for (uint256 i; i < gs.length; i++) if (gs[i] == msg.sender) { isG = true; break; }
        require(isG, "R3");

        bytes32 h = keccak256(newKey);
        Cand storage c = cands[account][h];
        if (c.first == 0 || block.timestamp > c.first + APPROVAL_WINDOW || c.first <= resetAt[account]) {
            c.epoch += 1; c.count = 0; c.first = uint64(block.timestamp); c.key = newKey;
        }
        require(approvedEpoch[account][h][msg.sender] != c.epoch + 1, "R4");
        approvedEpoch[account][h][msg.sender] = c.epoch + 1;
        c.count += 1;
        emit Approved(account, h, msg.sender, c.count, th);

        Pending storage p = pending[account];
        bool libre = p.ready == 0 || block.timestamp > p.ready + EXECUTE_WINDOW;
        if (c.count >= th && libre) {
            p.keyHash = h; p.ready = uint64(block.timestamp) + DELAY;
            emit RecoveryStarted(account, h, p.ready);
        }
    }

    function execute(address account) external {
        Pending memory p = pending[account];
        require(p.ready != 0, "R5");
        require(block.timestamp >= p.ready, "R6");
        require(block.timestamp <= p.ready + EXECUTE_WINDOW, "R7");
        bytes memory key = cands[account][p.keyHash].key;
        delete pending[account];
        resetAt[account] = uint64(block.timestamp);
        ISmartAccountRecovery(account).rotateOwnerKey(key);
        emit Recovered(account, p.keyHash);
    }

    /// Solo la propia cuenta (UserOp firmada por la clave actual del dueño) puede cancelar.
    function cancel() external {
        delete pending[msg.sender];
        resetAt[msg.sender] = uint64(block.timestamp);
        emit RecoveryCancelled(msg.sender);
    }

    function status(address account) external view returns (uint64 readyAt, bytes32 keyHash) { Pending memory p = pending[account]; return (p.ready, p.keyHash); }
}
