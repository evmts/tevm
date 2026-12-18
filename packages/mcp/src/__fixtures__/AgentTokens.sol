// SPDX-License-Identifier: MIT
// Balances live in slot 3, behind three padding variables, so slot 0 probing alone cannot find them.
pragma solidity ^0.8.20;

contract PaddedToken {
    uint256 public totalSupply;
    address public owner;
    string public name = "Padded";
    mapping(address => uint256) private _balances;

    event Transfer(address indexed from, address indexed to, uint256 value);
    error InsufficientBalance(uint256 have, uint256 want);

    constructor() { owner = msg.sender; }

    function balanceOf(address account) external view returns (uint256) { return _balances[account]; }

    function transfer(address to, uint256 amount) external returns (bool) {
        uint256 have = _balances[msg.sender];
        if (have < amount) revert InsufficientBalance(have, amount);
        _balances[msg.sender] = have - amount;
        _balances[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == owner, "only owner");
        _balances[to] += amount;
        totalSupply += amount;
        emit Transfer(address(0), to, amount);
    }

    function outOfBounds() external pure returns (uint256) {
        uint256[] memory values = new uint256[](1);
        return values[2];
    }
}

contract VyperLayoutToken {
    function balanceOf(address account) external view returns (uint256 value) {
        bytes32 key = keccak256(abi.encode(uint256(5), account));
        assembly { value := sload(key) }
    }
}

contract Router {
    function forward(address token, address to, uint256 amount) external returns (bool) {
        return PaddedToken(token).transfer(to, amount);
    }
}

contract PackedToken {
    struct Entry {
        uint8 balance;
        uint8 flag;
    }

    mapping(address => Entry) private _accounts;

    constructor() { _accounts[address(0xb0b)] = Entry(35, 1); }

    function balanceOf(address account) external view returns (uint256) { return _accounts[account].balance; }
}
