// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract RMarket {
    struct L { address seller; uint256 price; bool active; uint256 stock; }
    L[] public ls;
    function add(address s,uint256 p) external { ls.push(L(s,p,true,1)); }
    function setActive(uint256 i,bool a) external { ls[i].active=a; }
    function setStock(uint256 i,uint256 v) external { ls[i].stock=v; }
    mapping(uint256=>address) public buyerOf; mapping(uint256=>uint256) public txOf; mapping(uint256=>uint256) public listingOf;
    function setPurchase(uint256 pid,uint256 lid,address b,uint256 tx_) external { listingOf[pid]=lid; buyerOf[pid]=b; txOf[pid]=tx_; }
    mapping(uint256=>uint256) public requestOfListing; // id de anuncio de compra + 1
    function setRequest(uint256 lid,uint256 v) external { requestOfListing[lid]=v; }
    function purchases(uint256 i) external view returns (uint256,address,uint256,bool,uint256) { return (listingOf[i],buyerOf[i],txOf[i],false,0); }
    function listings(uint256 i) external view returns (address,uint256,uint8,uint8,uint8,uint256,bool,bool,uint256,string memory) {
        L storage l = ls[i]; return (l.seller,l.price,1,0,0,0,false,l.active,l.stock,"");
    }
}
contract RKyc {
    mapping(address=>bool) public ok;
    function set(address a,bool v) external { ok[a]=v; }
    function hasLevel(address a,uint8) external view returns (bool) { return ok[a]; }
}
contract RPrice {
    uint256 public r;
    function set(uint256 v) external { r=v; }
    function getJAGPrice() external view returns (uint256,uint256,uint256,uint256,uint256) { return (r,0,0,0,0); }
}

contract REscrow {
    mapping(uint256=>uint8) public st;
    function set(uint256 t,uint8 s) external { st[t]=s; }
    function getCore(uint256 t) external view returns (address a,address b,address c,uint256 d,uint256 e,uint256 f,uint256 g,uint256 h,uint8 s,uint8 k) { s = st[t]; }
}
contract RRetract {
    mapping(uint256=>bytes32) public retractTerms; mapping(uint256=>bool) public allowed; mapping(uint256=>uint8) public phase;
    function set(uint256 t,bytes32 h,bool a,uint8 ph) external { retractTerms[t]=h; allowed[t]=a; phase[t]=ph; }
    mapping(uint256=>bool) public holdsSet; mapping(uint256=>bool) public holdsV;
    function setHolds(uint256 t,bool h) external { holdsSet[t]=true; holdsV[t]=h; }
    function holdsFor(uint256 t) external view returns (bool) { return holdsSet[t] ? holdsV[t] : allowed[t]; }
    function terms(uint256 t) external view returns (uint8 c,bool a,uint256 d,uint256 e,uint256 f,uint256 g,uint256 h,uint8 ph) { a = allowed[t]; ph = phase[t]; }
}
