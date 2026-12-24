// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract RMarket {
    struct L { address seller; uint256 price; bool active; bool sold; }
    L[] public ls;
    function add(address s,uint256 p) external { ls.push(L(s,p,true,false)); }
    function setActive(uint256 i,bool a) external { ls[i].active=a; }
    function setSold(uint256 i,bool v) external { ls[i].sold=v; }
    function listings(uint256 i) external view returns (address,uint256,uint8,uint8,uint8,uint256,bool,bool,bool,string memory) {
        L storage l = ls[i]; return (l.seller,l.price,1,0,0,0,false,l.active,l.sold,"");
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
