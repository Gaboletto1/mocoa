// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract MockRegistry {
    mapping(address => address[]) g; mapping(address => uint8) t;
    function set(address u, address[] calldata gs, uint8 th) external { g[u] = gs; t[u] = th; }
    function guardiansOf(address u) external view returns (address[] memory, uint8) { return (g[u], t[u]); }
}
contract MockAccount {
    bytes public ownerPubKey; address public recoveryModule;
    constructor(address m, bytes memory k) { recoveryModule = m; ownerPubKey = k; }
    function rotateOwnerKey(bytes calldata k) external { require(msg.sender == address(this) || msg.sender == recoveryModule, "no"); ownerPubKey = k; }
    function call(address to, bytes calldata d) external { (bool ok,) = to.call(d); require(ok, "x"); } // simula UserOp del dueño
}
