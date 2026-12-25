// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract MJag {
    mapping(address=>uint256) public balanceOf; mapping(address=>mapping(address=>uint256)) public allowance;
    function mint(address a, uint256 v) external { balanceOf[a] += v; }
    function approve(address s, uint256 v) external returns (bool) { allowance[msg.sender][s] = v; return true; }
    function transfer(address t, uint256 v) external returns (bool) { balanceOf[msg.sender]-=v; balanceOf[t]+=v; return true; }
    function transferFrom(address f, address t, uint256 v) external returns (bool) { allowance[f][msg.sender]-=v; balanceOf[f]-=v; balanceOf[t]+=v; return true; }
}
contract MKyc {
    bool public deny; mapping(address=>bool) public denied;
    function setDeny(bool d) external { deny = d; }
    function setDenyFor(address a, bool d) external { denied[a] = d; }
    function hasLevel(address a, uint8) external view returns (bool) { return !deny && !denied[a]; }
}
contract MRef { function chainCostFor(address, uint256 a) external pure returns (uint256) { return a / 100; } }
contract MPrice { uint256 public p; function set(uint256 v) external { p = v; } function getJAGPrice() external view returns (uint256,uint256,uint256,uint256,uint256) { return (p,0,0,0,0); } }
contract MHold {
    uint256 public lastTx; uint256 public lastArb; bool public lastRetract; uint256 public calls; uint8 public lastCond; uint256 public lastExtra;
    function setTerms(uint256 t, uint8 c, bool r, uint256 e, uint256 a) external { lastTx=t; lastRetract=r; lastArb=a; lastCond=c; lastExtra=e; calls++; }
    function startWindows(uint256) external {}
}
contract MEscrow {
    MJag jag; MRef ref; uint256 public n; uint256 public lastAmount; uint8 public st;
    address public lastSeller; address public lastOnBehalf; uint256 public lastBps; uint256 public lastDelivery; uint8 public lastKyc;
    constructor(address j, address r) { jag = MJag(j); ref = MRef(r); }
    function setStatus(uint8 s) external { st = s; }
    function createTransaction(address seller, uint256 amount, uint256 bps, uint256 delivery, uint8 kycReq, address onBehalfOf) external returns (uint256) {
        lastSeller = seller; lastOnBehalf = onBehalfOf; lastBps = bps; lastDelivery = delivery; lastKyc = kycReq;
        uint256 need = amount + (amount*bps)/10000 + ref.chainCostFor(onBehalfOf, amount);
        jag.transferFrom(msg.sender, address(this), need); lastAmount = amount; return n++;
    }
    function getCore(uint256) external view returns (address,address,address,uint256,uint256,uint256,uint256,uint256,uint8,uint8) { return (address(0),address(0),address(0),0,0,0,0,0,st,0); }
    function confirmDelivery(uint256) external {} function autoRelease(uint256) external {} function openDispute(uint256) external {}
    function resolveDispute(uint256) external {} function approveCancellation(uint256) external {}
}
