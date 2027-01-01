// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

contract Coin {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        totalSupply += amount;
    }

    function approve(address spender, uint256 amount) external {
        allowance[msg.sender][spender] = amount;
    }

    function pull(address from, uint256 amount) external {
        require(allowance[from][msg.sender] >= amount, "allowance");
        require(balanceOf[from] >= amount, "balance");
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[msg.sender] += amount;
    }
}

contract Vault {
    Coin public immutable coin;
    mapping(address => uint256) public shares;
    uint256 public deposits;

    constructor(Coin coin_) {
        coin = coin_;
    }

    function deposit(uint256 amount) external {
        coin.pull(msg.sender, amount);
        shares[msg.sender] += amount;
        deposits++;
    }
}

/// A pool whose price moves with every swap, so each quote depends on the state left by the last swap.
contract Pool {
    uint256 public x = 1e24;
    uint256 public y = 1e24;

    function quote(uint256 amount) public view returns (uint256) {
        return (y * amount) / (x + amount);
    }

    function swap(uint256 amount, uint256 exactOut) external {
        require(quote(amount) == exactOut, "stale quote");
        x += amount;
        y -= exactOut;
    }
}
