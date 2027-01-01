// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract Token {
    mapping(address => uint256) public balanceOf;
    uint256 public totalSupply;
    event Transfer(address indexed from, address indexed to, uint256 value);
    error Insufficient(uint256 have, uint256 want);
    function mint(address to, uint256 v) external { balanceOf[to] += v; totalSupply += v; emit Transfer(address(0), to, v); }
    function transfer(address to, uint256 v) external returns (bool) {
        uint256 b = balanceOf[msg.sender];
        if (b < v) revert Insufficient(b, v);
        balanceOf[msg.sender] = b - v; balanceOf[to] += v;
        emit Transfer(msg.sender, to, v);
        return true;
    }
}

contract Vault {
    Token public immutable asset;
    mapping(address => uint256) public shares;
    mapping(address => uint256) public since;
    uint256 public totalShares;
    uint256 public rate = 3;
    constructor(Token t) { asset = t; }
    function seed(address who, uint256 s) external { shares[who] += s; totalShares += s; since[who] = block.timestamp; }
    function setRate(uint256 r) external { rate = r; }
    // Cross-contract read. Changes for every holder when the vault's token balance changes.
    function assetsOf(address who) external view returns (uint256) {
        return totalShares == 0 ? 0 : shares[who] * asset.balanceOf(address(this)) / totalShares;
    }
    // Depends on the clock, so it can change in a block with no writes.
    function pending(address who) external view returns (uint256) {
        return shares[who] * rate * (block.timestamp - since[who]);
    }
    // Reverts until the holder has shares.
    function requireShares(address who) external view returns (uint256) { require(shares[who] > 0, "no shares"); return shares[who]; }
    function etherOf(address who) external view returns (uint256) { return who.balance; }
    function codeSizeOf(address who) external view returns (uint256) { return who.code.length; }
}

/// Lower bound for polling many `f(uint160-sized argument) returns (one word)` reads on one target.
/// Input: 32-byte target, 32-byte left-aligned selector, then one word per read. Output: one word per read.
contract PackedReader {
    fallback() external {
        assembly {
            let target := calldataload(0)
            let n := sub(calldatasize(), 64)
            mstore(0, calldataload(32))
            for { let i := 0 } lt(i, n) { i := add(i, 32) } {
                calldatacopy(4, add(64, i), 32)
                if iszero(staticcall(gas(), target, 0, 36, add(64, i), 32)) { revert(0, 0) }
            }
            return(64, n)
        }
    }
}

/// Many small order books. A quote walks up to 32 price levels of one book.
contract Books {
    mapping(uint256 => uint256[32]) internal levels; // price << 128 | size
    function fill(uint256 book, uint256 seed) external {
        for (uint256 i = 0; i < 32; i++) levels[book][i] = (1000 + seed + i * 3) << 128 | (50 + (seed + i) % 17);
    }
    function setLevel(uint256 book, uint256 i, uint256 price, uint256 size) external { levels[book][i] = price << 128 | size; }
    /// `request` is book << 128 | amount.
    function quote(uint256 request) external view returns (uint256 cost) {
        uint256[32] storage book = levels[request >> 128];
        uint256 left = uint128(request);
        for (uint256 i = 0; i < 32 && left > 0; i++) {
            uint256 level = book[i];
            uint256 take = uint128(level) < left ? uint128(level) : left;
            cost += take * (level >> 128);
            left -= take;
        }
        require(left == 0, "too large");
    }
}
