// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Red de apoyo: cada usuario (su SmartAccount) fija sus guardianes y el umbral M.
/// Primera configuración: inmediata. Cambios posteriores: retardo de 48 h (cancelable), para que
/// un cambio malicioso no pase inadvertido. Lo consumen RecoveryModule y, a futuro, GPS Categoría B.
contract SupportNetworkRegistry {
    uint64 public constant DELAY = 48 hours;
    uint8 public constant MAX_GUARDIANS = 10;

    struct Set { address[] gs; uint8 th; }
    mapping(address => Set) private active;
    mapping(address => Set) private queued;
    mapping(address => uint64) public readyAt;

    event GuardiansSet(address indexed user, address[] guardians, uint8 threshold);
    event GuardiansQueued(address indexed user, address[] guardians, uint8 threshold, uint64 readyAt);
    event GuardiansCancelled(address indexed user);

    function setGuardians(address[] calldata gs, uint8 th) external {
        require(th >= 2 && th <= gs.length && gs.length <= MAX_GUARDIANS, "S1");
        for (uint256 i; i < gs.length; i++) {
            require(gs[i] != address(0) && gs[i] != msg.sender, "S2");
            for (uint256 j; j < i; j++) require(gs[j] != gs[i], "S3");
        }
        _applyIfDue(msg.sender); // un cambio ya vencido pasa a vigente antes de encolar otro
        if (active[msg.sender].gs.length == 0) {
            active[msg.sender] = Set(gs, th);
            emit GuardiansSet(msg.sender, gs, th);
        } else {
            queued[msg.sender] = Set(gs, th);
            readyAt[msg.sender] = uint64(block.timestamp) + DELAY;
            emit GuardiansQueued(msg.sender, gs, th, readyAt[msg.sender]);
        }
    }

    function cancelChange() external {
        require(readyAt[msg.sender] != 0 && block.timestamp < readyAt[msg.sender], "S5"); // lo vencido ya rige
        delete queued[msg.sender]; delete readyAt[msg.sender]; emit GuardiansCancelled(msg.sender);
    }

    function _applyIfDue(address user) private {
        uint64 r = readyAt[user];
        if (r != 0 && block.timestamp >= r) {
            active[user] = queued[user]; delete queued[user]; delete readyAt[user];
            emit GuardiansSet(user, active[user].gs, active[user].th);
        }
    }

    function applyGuardians(address user) external {
        require(readyAt[user] != 0 && block.timestamp >= readyAt[user], "S4");
        _applyIfDue(user);
    }

    /// Conjunto vigente (un cambio cuyo retardo ya venció cuenta como vigente aunque nadie lo haya aplicado).
    function guardiansOf(address user) external view returns (address[] memory, uint8) {
        uint64 r = readyAt[user];
        Set storage s = (r != 0 && block.timestamp >= r) ? queued[user] : active[user];
        return (s.gs, s.th);
    }
}
