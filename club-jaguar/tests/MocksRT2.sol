// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
// Escrow minimo: solo lo que RetractWarranty consulta. releaseHeld exige Held (7) como el real.
contract MEsc2 {
    struct C { address buyer; address realBuyer; address seller; uint256 amount; uint256 sellerAmount; uint8 status; }
    mapping(uint256 => C) public c;
    mapping(uint256 => mapping(address => uint256)) public paid;
    function set(uint256 id, address buyer, address seller, uint256 amount, uint8 status) external {
        c[id] = C(address(0xE5C), buyer, seller, amount, amount, status);
    }
    function setStatus(uint256 id, uint8 s) external { c[id].status = s; }
    function authorizedOperators(address) external pure returns (bool) { return true; }
    function getCore(uint256 id) external view returns (address a, address b, address s, uint256 am, uint256 sa, uint256 f1, uint256 f2, uint256 f3, uint8 st, uint8 k) {
        C storage x = c[id]; return (x.buyer, x.realBuyer, x.seller, x.amount, x.sellerAmount, 0, 0, 0, x.status, 0);
    }
    function releaseHeld(uint256 id, address to, uint256 amount) external {
        require(c[id].status == 7, "H");
        c[id].sellerAmount -= amount; if (c[id].sellerAmount == 0) c[id].status = 2;
        paid[id][to] += amount;
    }
    function moduleHold(address, uint256) external {}
    function moduleRelease(address, uint256) external {}
    function moduleRefundArb(uint256) external {}
}
// Arbitraje minimo para claimWarranty/disputeReturn
contract MArb2 {
    uint256 public n;
    function openDispute(uint256, address, address, uint256) external returns (uint256) { return ++n; }
    function depositFee(uint256, uint256) external {}
}
