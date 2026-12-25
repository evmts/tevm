// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Authored test fixture: a minimal ERC-20 with open minting.
contract Token {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    event Transfer(address indexed from, address indexed to, uint256 amount);
    error Insufficient(uint256 have, uint256 want);

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed < amount) revert Insufficient(allowed, amount);
        allowance[from][msg.sender] = allowed - amount;
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) private {
        uint256 have = balanceOf[from];
        if (have < amount) revert Insufficient(have, amount);
        balanceOf[from] = have - amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

/// Authored test fixture: a constant-product pool with a 0.3% fee.
contract Pool {
    Token public immutable a;
    Token public immutable b;
    uint256 public reserveA;
    uint256 public reserveB;

    error Slippage(uint256 out, uint256 minOut);

    constructor(Token a_, Token b_) {
        a = a_;
        b = b_;
    }

    /// Adopt the balances already transferred to the pool as its reserves.
    function sync() external {
        reserveA = a.balanceOf(address(this));
        reserveB = b.balanceOf(address(this));
    }

    function quote(bool aForB, uint256 amountIn) public view returns (uint256) {
        (uint256 x, uint256 y) = aForB ? (reserveA, reserveB) : (reserveB, reserveA);
        uint256 net = amountIn * 997;
        return (net * y) / (x * 1000 + net);
    }

    function swap(bool aForB, uint256 amountIn, uint256 minOut) external returns (uint256 out) {
        out = quote(aForB, amountIn);
        if (out < minOut) revert Slippage(out, minOut);
        (Token tin, Token tout) = aForB ? (a, b) : (b, a);
        tin.transferFrom(msg.sender, address(this), amountIn);
        tout.transfer(msg.sender, out);
        if (aForB) {
            reserveA += amountIn;
            reserveB -= out;
        } else {
            reserveB += amountIn;
            reserveA -= out;
        }
    }
}
