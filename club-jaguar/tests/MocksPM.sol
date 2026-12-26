// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract PTok {
    mapping(address=>uint256) public balanceOf; mapping(address=>mapping(address=>uint256)) public allowance;
    function mint(address a,uint256 v) external { balanceOf[a]+=v; }
    function approve(address s,uint256 v) external returns (bool) { allowance[msg.sender][s]=v; return true; }
    function transfer(address to,uint256 v) external returns (bool) { require(balanceOf[msg.sender]>=v,"bal"); balanceOf[msg.sender]-=v; balanceOf[to]+=v; return true; }
    function transferFrom(address f,address to,uint256 v) external returns (bool) {
        require(allowance[f][msg.sender]>=v,"JAG: insufficient allowance"); require(balanceOf[f]>=v,"JAG: balance");
        allowance[f][msg.sender]-=v; balanceOf[f]-=v; balanceOf[to]+=v; return true; }
}
contract PFeed {
    int256 public answer; uint256 public updatedAt;
    function set(int256 a,uint256 t) external { answer=a; updatedAt=t; }
    function decimals() external pure returns (uint8) { return 8; }
    function latestRoundData() external view returns (uint80,int256,uint256,uint256,uint80) { return (1,answer,updatedAt,updatedAt,1); }
}
contract PReg {
    uint256 public usd;
    function set(uint256 u) external { usd=u; }
    function getJAGPrice() external view returns (uint256,uint256,uint256,uint256,uint256) { return (14716,usd,0,0,0); }
}
contract PKyc {
    mapping(address=>uint8) public lv;
    function set(address a,uint8 l) external { lv[a]=l; }
    function getLevel(address a) external view returns (uint8) { return lv[a]; }
}
